# Episode daemon greeting budget

`PrimeSessionPublisher` defaults to Claw's `DaemonJsonlClient` for cross-session
Episode reads and delivery. This is an outbound client inside the plugin, not
a separate daemon. Ordinary in-process ExtensionAPI calls are unchanged.

The default budgets are separate:

- Socket connection: 3 seconds.
- Complete valid JSONL daemon hello after connection: 15 seconds.
- Subsequent command result: 30 seconds, starting after the hello.

No command is written before a valid hello. The greeting change does not change
wire format, mutation ACKs, delivery outcomes, or add retry/replay. It aligns the
Claw-owned greeting boundary with external Prime Agent Pi task PAPI-319; it does
not modify Pi or rely on a Pi change to fix this client.

Focused tests in `tests/spec_episode_extension.test.mjs`, named
`default publisher daemon greeting: ...`, use a private synthetic Unix socket and
the default publisher constructor. Valid whole and split greetings arrive after
3.2 seconds of real time. Missing, incomplete, invalid (including JSON `null`), and early-close cases
assert no command write; only negative hello timers are shortened in the tests.
The positive flow exercises read preflight, one synthetic execute, its ACK, and
a read barrier. Tests assert the actual 3000/15000/30000 timer defaults.

Candidate evidence belongs in PRIMECLAW-82. Run the Node suite through the
repository's Docker Tier 1 fixture, not the host plugin installation:

```sh
python3 -m pytest tests/test_reviewed_plan_extension.py::test_spec_episode_node_suite -q -m container
scripts/test-tier1.sh --probe
```

These tests do not establish the cause of the December 11 handshake incident,
live recovery, activation, or loaded-generation success. Historical installed-file
hashes in PRIMECLAW-82 identify file content only, not the whole installed
generation or what an existing process loaded. No global apply/check, restart,
shared-daemon probe, or historical assignment replay is part of this change.

## 2026-12-11 initial checkpoint (superseded validation status)

Source SHA-256 (`extension-support/spec-episode.ts`):
`0aa3ba0259cef50aa39c3f49a7154ed42fc6a4edd8d761e71f30a9c67eb3b058`.

An offline, read-only Docker run of the six focused Node tests passed (6/6).
The whole and split delayed greetings completed in about 3.28 seconds each.
A disposable source copy restoring only the old hello `timeoutMs` failed the
same delayed-valid test at about 3.06 seconds, before command write.

The diagnostic image was the Tier 1 source-builder image
`sha256:2fb08c86fef6ba9364a528326baa72c6127fc99614e58e1a4355066a9614e715`.
Run Node with `--experimental-strip-types --test` and
`--test-name-pattern='^default publisher daemon greeting:'`; mount only a copy of
plugin source and this test file, read-only, with `--network none`,
`--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, and a writable
`/tmp` tmpfs. The baseline uses the same test with pattern
`^default publisher daemon greeting: delayed-valid$` and only the hello timer
restored to its previous value.

The initial required Tier 1 attempts were blocked while downloading Bun:
`curl: (60) SSL certificate problem: self-signed certificate in certificate chain`.
The full bridge had not reached its test body. The focused diagnostic alone was
not Tier 1 acceptance. The accepted revision below clears this build blocker.

## Accepted revision and completed validation

The frame reader ignores non-object JSON values before accessing fields. This
includes `null`, which previously raised an uncaught callback exception. The
new default-publisher null-greeting regression passed in offline read-only Docker;
a disposable copy removing only the guard reproduced that exact `TypeError`.
An invalid frame still cannot authorize a command write; without a valid hello,
the unchanged hello deadline bounds the wait.

The two Tier 1 entry points now share `scripts/testing/tier1_image.py` to capture
optional public CA roots using the existing source-builder PEM validation.
Selection is `NODE_EXTRA_CA_CERTS`, then `SSL_CERT_FILE`, then `CURL_CA_BUNDLE`.
Unset selectors create an empty input and keep normal image roots. Explicit
invalid inputs fail without printing certificate contents or the host path.
Both Docker stages append the validated roots to their normal CA bundle and
use normal TLS verification. The captured public PEM is a run-owned, ignored
build input, included in the image input hash; it is not a tracked artifact.
No credentials or host/global trust configuration are changed.

Validated `spec-episode.ts` SHA-256:
`5bdfdcb325097384e40d2473c0aedc7d4301b206c42df7f6f8abe23bd06b503e`.
The 3000/15000/30000 budgets remain unchanged by this revision.

Completed sequentially, with no overlapping builds:

1. `scripts/test-tier1.sh --probe` passed. Run
   `20261211T191420Z-48601-06b19560` records isolated plugin checks, offline RPC
   probe, absent runtime network, verified teardown and a passed manifest.
2. `python -m pytest tests/test_reviewed_plan_extension.py::test_spec_episode_node_suite -q -m container`
   passed (1 bridge, 439.30 seconds). Run `20261211T192234Z-60591-a7b7120a`
   records absent runtime network, verified teardown and a passed manifest.
   The bridge requires the complete candidate Node suite to succeed and the
   disposable old-timeout delayed-valid case to fail before command write.
   Per-test Node logs were temporary and were removed by normal fixture cleanup.
3. Fast validation of the CA helper, fixture, driver, Dockerfile and existing
   source builder passed: 110 tests and 108 subtests (44.05 seconds).

Manifests live under `.test-results/<run-id>/tier1/manifest.json` locally.
Both runs used the supported source release `cwd-fix-v0.9.8-r1` at
`a1faacd53ac4473a75de1d434afaf50945c2f647`. The fixture runtime was Prime Agent
0.9.8; this is candidate compatibility evidence, not proof of a loaded host
runtime generation. No TLS bypass, live/shared-daemon probe, activation,
restart, incident-causation proof or assignment replay occurred.
