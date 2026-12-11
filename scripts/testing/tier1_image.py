"""Capture optional host public TLS roots for the isolated Tier-1 image."""

from __future__ import annotations

import os
import re
from pathlib import Path
import sys

from scripts.testing import provenance, source_builder


def prepare_context(context: Path) -> tuple[str, str]:
    """Add only validated public PEM roots; an unset selector uses image defaults."""
    selected = next((os.environ[key] for key in
                     ("NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE")
                     if os.environ.get(key)), None)
    ca_bytes = b""
    if selected:
        try:
            ca_bytes = source_builder._read_public_ca(Path(selected))
        except (OSError, source_builder.BuilderError):
            raise RuntimeError(
                "Tier-1 public CA input must be a readable absolute regular PEM "
                "certificate bundle (NODE_EXTRA_CA_CERTS, SSL_CERT_FILE, or CURL_CA_BUNDLE)"
            ) from None
    ca_bytes = re.sub(rb"(?m)^#[^\r\n]*(?:\r?\n|$)", b"", ca_bytes)
    (context / "public-ca.pem").write_bytes(ca_bytes)
    return (provenance.sha256_file(context / "Dockerfile"),
            provenance.hash_declared_inputs(context, ["Dockerfile", "public-ca.pem"]))


if __name__ == "__main__":
    try:
        print("\t".join(prepare_context(Path(sys.argv[1]))))
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        raise SystemExit(1)
