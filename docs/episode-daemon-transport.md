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
3.2 seconds of real time. Missing, incomplete, invalid, and early-close cases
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

## 2026-12-11 candidate check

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

**Required Tier 1 remains blocked, not passed.** Both prescribed entry points
were attempted. The source-release builder succeeded with the verified supported
annotated tag, but the Tier 1 image failed while downloading Bun:
`curl: (60) SSL certificate problem: self-signed certificate in certificate chain`.
The full Node-suite bridge never reached its test body. The isolated focused
check does not replace the required Tier 1 result. Restore trusted build-time
TLS for the existing Docker fixture, then rerun the prescribed commands before
acceptance. No TLS verification was disabled and no trust-store change is part
of this patch.
