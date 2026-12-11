"""Fast public-CA capture tests; no Docker or network access."""
import os
from pathlib import Path
import ssl
import subprocess
import sys
from unittest import mock

import pytest

from scripts.testing import provenance, tier1_image


@pytest.fixture
def context(tmp_path):
    (tmp_path / "Dockerfile").write_text("FROM scratch\n")
    with mock.patch.dict(os.environ, {}, clear=True):
        yield tmp_path


def test_unset_ca_preserves_default_and_hashes_empty_input(context):
    docker_hash, input_hash = tier1_image.prepare_context(context)
    assert (context / "public-ca.pem").read_bytes() == b""
    assert docker_hash == provenance.sha256_file(context / "Dockerfile")
    assert input_hash == provenance.hash_declared_inputs(
        context, ["Dockerfile", "public-ca.pem"])


@pytest.mark.parametrize("selector", ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE"])
def test_public_roots_captured_and_included_in_hash(context, selector):
    default_hash = tier1_image.prepare_context(context)[1]
    # Public root from the Python installation's existing trust store, not credentials.
    roots = ssl.create_default_context().get_ca_certs(binary_form=True)
    assert roots
    pem = ssl.DER_cert_to_PEM_cert(roots[0]).encode("ascii")
    source = context / "host-root.pem"
    source.write_bytes(pem)
    with mock.patch.dict(os.environ, {selector: str(source)}):
        result = tier1_image.prepare_context(context)
    assert (context / "public-ca.pem").read_bytes() == pem
    assert result[1] != default_hash


@pytest.mark.parametrize("content", [b"", b"not a certificate", b"-----BEGIN PRIVATE KEY-----\nAA==\n-----END PRIVATE KEY-----\n"])
def test_invalid_explicit_ca_rejected_without_content_or_path(context, content):
    source = context / "private-host-path.pem"
    source.write_bytes(content)
    with mock.patch.dict(os.environ, {"NODE_EXTRA_CA_CERTS": str(source)}):
        with pytest.raises(RuntimeError, match="readable absolute regular PEM") as caught:
            tier1_image.prepare_context(context)
    assert str(source) not in str(caught.value)
    assert not (context / "public-ca.pem").exists()


def test_missing_explicit_ca_cli_fails_usefully_without_host_path(context):
    env = dict(os.environ, NODE_EXTRA_CA_CERTS=str(context / "missing-private.pem"))
    result = subprocess.run(
        [sys.executable, "-m", "scripts.testing.tier1_image", str(context)],
        env=env, capture_output=True, text=True)
    assert result.returncode != 0
    assert "public CA input" in result.stderr
    assert str(context) not in result.stderr
    assert not result.stdout


def test_both_entrypoints_use_shared_capture_and_each_stage_uses_verified_trust():
    repo = Path(__file__).resolve().parents[1]
    assert 'scripts.testing.tier1_image "$BUILD_CONTEXT"' in (repo / "scripts/test-tier1.sh").read_text()
    assert "tier1_image.prepare_context(build_context)" in (repo / "tests/conftest.py").read_text()
    stages = (repo / "docker/test.Dockerfile").read_text().split("FROM ubuntu:24.04 AS ")[1:]
    assert len(stages) == 2
    for stage in stages:
        assert "COPY public-ca.pem /tmp/public-ca.pem" in stage
        assert "cat /tmp/public-ca.pem >> /etc/ssl/certs/ca-certificates.crt" in stage
        for key in ("SSL_CERT_FILE", "CURL_CA_BUNDLE", "NODE_EXTRA_CA_CERTS", "GIT_SSL_CAINFO"):
            assert key + "=/etc/ssl/certs/ca-certificates.crt" in stage
        assert "--insecure" not in stage
