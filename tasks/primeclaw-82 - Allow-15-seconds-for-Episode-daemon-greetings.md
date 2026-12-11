---
id: PRIMECLAW-82
title: Allow 15 seconds for Episode daemon greetings
status: Done
assignee: []
created_date: '2026-12-11 18:45'
updated_date: '2026-12-11 19:37'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - src/prime-agent-plugin/extensions/reviewed-plan.ts
  - src/prime-agent-plugin/asset-inventory.json
  - >-
    PAPI-319 (external Prime Agent Pi coordination task: Allow 15 seconds for
    daemon greetings)
  - >-
    https://github.com/PrimeIntellect-ai/prime-agent/blob/v0.10.0/crates/pa-cli/src/daemon_client.rs#L19-L23
documentation:
  - docs/episode-daemon-transport.md
modified_files:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - tests/spec_episode_extension.test.mjs
  - docs/episode-daemon-transport.md
  - tests/test_reviewed_plan_extension.py
  - scripts/testing/tier1_image.py
  - tests/conftest.py
  - scripts/test-tier1.sh
  - docker/test.Dockerfile
  - tests/test_tier1_fixture.py
  - tests/test_tier1_image.py
  - tests/test_tier1_image_ca.py
priority: p1
type: bug
ordinal: 166000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Joe authorized a reviewable Claw correction task after verifying that the plugin contains its own outbound daemon-protocol client for cross-session Episode operations. Claw remains an in-process Prime Agent plugin; this is not a separate daemon. Ordinary local plugin operations can use native ExtensionAPI calls and are outside this correction.

Correct the independently implemented DaemonJsonlClient greeting boundary so a valid daemon hello after 3 seconds but before a 15-second greeting deadline is accepted. Align this bounded behavior with the separately owned Prime Agent Pi task PAPI-319, whose current native specification is “Allow 15 seconds for daemon greetings” (In Progress, read 2026-12-11). PAPI-319 is external coordination context, not a local Backlog dependency and not authority to edit Pi.

Scope is the smallest Claw transport correction and focused regression evidence. Preserve distinct socket-connect and request budgets, wire behavior, existing delivery outcomes and no-duplicate mutation/replay rules. Cover the actual default PrimeSessionPublisher path used by Episode read preflight and delivery, rather than proving only an unused helper. Do not replace the whole client or redesign transport without demonstrated need. This task records the greeting-tolerance defect separately from the unresolved cause of the December 11 handshake incident; a longer valid-greeting window is not a demonstrated causal incident fix.

Verified source context at primary main 42dc8de02ea91d4e132ccceb14924eba30a5ae41: src/prime-agent-plugin/extension-support/spec-episode.ts defines DaemonJsonlClient at line 562; connect(timeoutMs = 3000) at line 585 supplies separate connect and hello timers; request at line 609 has its own later request timeout. PrimeSessionPublisher at lines 774–779 defaults to this client, not native Pi DaemonClient. For example, registered handoff_task_episode reaches the published-Backlog publisher/read-preflight path at lines 2304–2305 and 1582–1583, then cross-session delivery at 1622–1623.

File-level provenance: canonical source SHA256 624a48cd8ee5ba00582543c61d82a18f7d1285b9a3625cb9c1637555f964835c differs from installed ~/.prime/agent/extension-support/spec-episode.ts SHA256 898e8466f3309c3366276b93dbadfeac6b9ef20ebf81b823c0886397500a6e57. Installed bytes exactly match that source file at historical commit fa2bc6ddf697034e7573452162e6c2d085f572c2 (Git blob db13721c40370005d881c826ba0665b4037f5ee7). Both contain the 3-second default. This proves historical file content only, not full installed-generation provenance or the code loaded by a running process. Native Pi fixes do not automatically alter this Claw-owned implementation or its installed copy.

Joe subsequently authorized the delegated engineer to plan, implement, validate, independently review, merge to canonical main, and publish this exact task without redundant phase approval. Joe later explicitly allowed Episode placement and the manager prefers an isolated Episode before implementation. No implementation or allocation has begun; use the supported implement-task readiness path after this plan is published. Native Pi edits, live/shared-daemon probes or assignment replay, global apply/check, activation, restart, and release remain outside scope. Candidate plugin validation must use the repository’s prescribed isolated Docker workflow. Later runtime activation and loaded-generation UAT require their own authority. No matching existing Claw task or greeting owner was found in the synchronized editable task store and ownership registry at authoring time. Historical lookup limits are not a reason to reopen unrelated PRIMECLAW-18, 62, or 79.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Claw’s independently implemented Episode daemon transport accepts a complete valid hello after 3 seconds and before its 15-second greeting deadline through the default PrimeSessionPublisher path. Socket-connect and subsequent request budgets remain distinct and unchanged; ordinary in-process plugin calls are not rerouted.
- [x] #2 Focused isolated regression tests demonstrate that the old 3-second greeting boundary fails the delayed-valid case and the correction passes it. Cover valid split hello frames, bounded missing or invalid hello, and early close, with no command write before a valid hello and no duplicate or replay of a synthetic mutation.
- [x] #3 Required Docker Tier 1 validation passes for plugin-source changes. Record exact tested source and focused regression evidence, external alignment with PAPI-319, and the limits of installed-file versus running-generation provenance. Do not claim incident root cause, live recovery, installed activation, or loaded-generation success from candidate tests.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. In spec-episode.ts, separate the daemon hello deadline from socket connect: retain the 3-second socket-connect default, allow 15 seconds for a complete valid daemon hello, and retain the later 30-second request default. Keep wire format, ACK/delivery outcomes, command ordering, and no replay behavior unchanged.
2. Add focused isolated Unix-socket regression coverage through the default PrimeSessionPublisher transport for a valid greeting delayed beyond 3 seconds (including split frames), missing/invalid greeting and early close. Assert no command before valid hello and one synthetic mutation only; prove the delayed-valid case fails against the old boundary. Reuse existing synthetic transport fixtures where practical. Test-only shortened timers may bound negative cases while asserting real default timer values.
3. Run the focused regressions and required Docker Tier 1 probe using candidate isolation only. Record exact source/test evidence and a short transport note under docs; PAPI-319 is external alignment, not a local dependency or authority to modify Pi. Do not infer incident causation or runtime activation.
4. Obtain independent same-provider review, resolve concrete in-scope findings, publish the code candidate, merge to canonical main and push under Joe’s existing authority. Publish current task evidence/status through native Backlog exact-ticket-only independent history. No global activation, restart or historical replay.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented one bounded transport slice: only the hello timer changes from the socket-connect timeout to 15_000; connect remains 3000 and command result remains 30_000. Added six default PrimeSessionPublisher synthetic-socket cases and a disposable old-boundary proof in the Tier 1 bridge; documented behavior/evidence in docs/episode-daemon-transport.md.

Verified focused evidence: offline read-only Docker image sha256:2fb08c86fef6ba9364a528326baa72c6127fc99614e58e1a4355066a9614e715 runs actual candidate source SHA256 0aa3ba0259cef50aa39c3f49a7154ed42fc6a4edd8d761e71f30a9c67eb3b058. Six greeting tests pass, including real 3.2-second delayed whole/split hellos, missing, partial, invalid and early close. One synthetic mutation plus ACK only, no early write or retry. Disposable old-timeout copy fails delayed-valid at ~3.06s before command write; candidate delayed cases pass at ~3.28s. PAPI-319 is external alignment only, not authority for Pi edits.

BLOCKER: Required Tier 1 validation has not passed. scripts/test-tier1.sh --probe was attempted; initial source-inventory failures came from a symlinked /var input (resolved to /private), followed by a missing-image inspection failure during overlapping builds. The prescribed pytest bridge then built the verified cwd-fix-v0.9.8-r1 source release successfully but failed building docker/test.Dockerfile before any test body. A bounded direct replay of that exact image build captured the concrete cause: curl (60), self-signed certificate in certificate chain, downloading https://bun.sh/install. No TLS verification bypass, global apply/check, live/shared-daemon probe, assignment replay, activation or restart occurred.

Unblock condition: restore trusted TLS access for the existing Docker test-image build and rerun scripts/test-tier1.sh --probe plus python -m pytest tests/test_reviewed_plan_extension.py::test_spec_episode_node_suite -q -m container (the revised bridge includes old-boundary proof). The focused diagnostic is not a substitute for the required Tier 1 result. Leave AC3 unchecked; owner decides lifecycle status and review/merge readiness.

Evidence: .test-results/20261211T185537Z-28750-886ad28e/tier1/{source-build.json,manifest.json,setup.log}; local diagnostic logs under /private/var/folders/4_/twy0wz3s1mq650wnqzn1b8rr0000gq/T/pc82-validation-h9h3zpa_/{focused.log,old-focused.log,build-diag.log,suite.log}. Full builder image identity: sha256:2fb08c86fef6ba9364a528326baa72c6127fc99614e58e1a4355066a9614e715. Historical installed file hashes identify content, not loaded/runtime generation. No incident root-cause or live recovery claim.

Published resumable code checkpoint c1e59dd8f178ccdbae916c5863084cdddc39ab4d on JLanders/prime-claw-primeclaw-82-episode-c751aa1f; push succeeded and code working tree is clean/up to date with origin. Required git pull --rebase origin main advanced the parent before publication; the tested spec-episode.ts SHA256 remains 0aa3ba0259cef50aa39c3f49a7154ed42fc6a4edd8d761e71f30a9c67eb3b058. No task files entered the code commit. This is a blocked resumable checkpoint, not a Tier 1-passed candidate or merge-ready report. Full suite bridge (including its added baseline orchestration) still needs prescribed execution after TLS repair. Owner retains status and disposition.

Accepted revision implemented locally: minimal non-null/object guard before daemon frame field access; default-publisher JSON-null greeting regression uses the existing bounded negative hello timer and proves pre-write failure without retry. Isolated offline read-only Docker null regression passed; a disposable copy removing only this guard fails with uncaught TypeError (message.type on null). Existing 15_000 hello, 3000 connect and 30_000 request budgets unchanged. Minimum secure Tier1 fixture/driver CA forwarding is being implemented separately; required Tier1/bridge still pending. No live probes, TLS bypass or activation.

Accepted revision validation completed. spec-episode.ts SHA256 5bdfdcb325097384e40d2473c0aedc7d4301b206c42df7f6f8abe23bd06b503e. Minimal non-null/object frame guard prevents JSON-null callback exception; new default publisher null case passes in offline read-only Docker, removing only guard reproduces uncaught TypeError. Timer budgets remain 3000/15000/30000. Both fixture and driver use shared public-PEM validation/capture (NODE_EXTRA_CA_CERTS, SSL_CERT_FILE, CURL_CA_BUNDLE precedence), hashed isolated build input, normal OS roots plus selected validated public roots in both stages, no TLS bypass/host trust mutation/certificate material in Git or logs. Explicit invalid inputs fail sanitized. Fast CA/fixture/driver/Dockerfile/source-builder tests: 110 passed + 108 subtests in 44.05s.
Required validation now PASSED sequentially: scripts/test-tier1.sh --probe => .test-results/20261211T191420Z-48601-06b19560/tier1/manifest.json (passed, no failure codes, runtime network absent, teardown clean); full python -m pytest tests/test_reviewed_plan_extension.py::test_spec_episode_node_suite -q -m container => 1 passed in 439.30s, manifest .test-results/20261211T192234Z-60591-a7b7120a/tier1/manifest.json passed with network absent/clean teardown. Bridge asserts entire candidate Node suite succeeds and disposable old-timeout delayed-valid fails before command write. Normal ctmp cleanup removed per-test Node logs; bridge pass plus manifests retained. No overlapping or redundant parallel builds. Both used supported source release cwd-fix-v0.9.8-r1 at a1faacd53ac4473a75de1d434afaf50945c2f647, fixture runtime0.9.8. docs/episode-daemon-transport.md now distinguishes initial failed checkpoint from completed revision. No incident root-cause/live recovery, activation, restart, live/shared probe, Pi edit or replay claim. Candidate awaits owner review; status unchanged.

Published validated revision code HEAD 9d888894ce1c4a87cd5ea87355312f5ac6195a3b on JLanders/prime-claw-primeclaw-82-episode-c751aa1f; direct origin ref matched exact OID after non-force push. Code worktree clean and up to date with upstream. This commit preserves tested source hash 5bdfdcb325097384e40d2473c0aedc7d4301b206c42df7f6f8abe23bd06b503e; docs-only evidence update followed the successful test runs. Candidate awaits owner review; no merge or lifecycle mutation. Test containers and source builders have verified clean teardown; delegated CA worker is finished and removed. No active validation jobs remain.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: Prime Claw owner
created: 2026-12-11 19:03
---
Owner accepted the published validation blocker at task history cc0309096f9c45fb1efd37f7c312067ea1490409 and code c1e59dd8f178ccdbae916c5863084cdddc39ab4d. Required Tier1 image Bun download fails trusted TLS certificate validation; focused Docker regressions are not Tier1 acceptance. Independent review and scoped read-only TLS diagnosis are underway. Unblock: restore trusted build-time HTTPS and pass prescribed Docker Tier1 plus Node bridge; no TLS bypass or activation.
---

author: Prime Claw owner
created: 2026-12-11 19:06
---
Owner resumes in-scope revision: TLS diagnosis identifies missing test-image trust forwarding; manager authorized minimal isolated fixture/driver support using existing trusted CA with TLS verification intact. This clears the access/scope decision, not validation acceptance; AC3 remains pending. Accepted owner revision: retain the bounded greeting correction. Fix the material invalid-greeting null case found by independent openai-codex/gpt-6.2-astra review: JSON null currently throws at message.type in onData, outside the request promise. Add a minimal non-null/object check before field access and a default-publisher regression proving bounded pre-write failure; do not redesign transport. Separately resolve existing Tier1 TLS setup using the already host-trusted PEM, secure isolated build support only as necessary. Manager explicitly authorizes this minimal fixture/driver repair within validation scope. Current driver copies Dockerfile into isolated context; backlog_builder Bun curl does not inherit host SSL_CERT_FILE/CURL_CA_BUNDLE (source-release builder trust already succeeds). Keep PEM bytes out of Git/logs and preserve normal TLS verification; avoid credentials, keychain, browser, global config/activation/restart/Pi changes/live probes/replay. Reuse existing public CA handling where practical. Add proportionate fixture tests, then rerun scripts/test-tier1.sh --probe and full Node pytest bridge with old-boundary proof sequentially, not overlapping builds. Current code checkpoint c1e59dd8f178ccdbae916c5863084cdddc39ab4d; exact spec hash0aa3ba0259cef50aa39c3f49a7154ed42fc6a4edd8d761e71f30a9c67eb3b058. Six focused tests pass, required Tier1 remains pending. Revise stale docs/evidence after actual validation; publish coherent code and native content promptly. Plans/approaches revisable; scope remains greeting correction plus minimum safe validation support.
---

author: Prime Claw owner
created: 2026-12-11 19:36
---
Owner accepted final independent openai-codex/gpt-6.2-astra review: no material findings on9d888894ce1c4a87cd5ea87355312f5ac6195a3b. Integrated current main2c102e09c81129822c9d1e8de34832e82b3158f2 into proven-idle Episode; pushed candidatebb02c2d4f756d667f5ca8089a16ba8d2d3d3b151 differs from reviewed tree only by existing owner observation bookkeeping in .prime-claw/ownership.json. Required Tier1 probe/full Node bridge passed. Tuple PRIMECLAW-82/main/target2c102e09c81129822c9d1e8de34832e82b3158f2/candidatebb02c2d4f756d667f5ca8089a16ba8d2d3d3b151. Existing Joe authority permits merge/push and attributable cleanup. Nonblocking general testing-strategy build-input wording remains optional; task-specific docs correctly name CA input.
---

author: Prime Claw owner
created: 2026-12-11 19:37
---
Owner merged authorized tuple PRIMECLAW-82/main/target2c102e09c81129822c9d1e8de34832e82b3158f2/candidatebb02c2d4f756d667f5ca8089a16ba8d2d3d3b151 via fast-forward; normal push succeeded and local/upstream/direct origin main equal candidate. Fresh provider list proved exact Episode and explicit child idle/no unfinished or queued work before merge. Final Astra review no material findings; required Docker probe/full Node bridge passed. Unrelated primary templates.json bytes and index preserved unchanged by ordinary Git fast-forward; no stash/reset/absorption. No activation/restart or incident-causation claim. Proceeding with already-authorized attributable merged cleanup.
---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Implemented 15-second complete-valid daemon hello tolerance on the default PrimeSessionPublisher transport; socket-connect stays 3 seconds and request stays 30 seconds. Added delayed/split, missing/partial/invalid/null/early-close socket regressions with pre-write/no-retry assertions and old-boundary failure proof. Added minimal null frame guard and secure isolated public-CA forwarding for Tier1 build access. Required Tier1 probe and full Node bridge pass sequentially; fast validation 110 tests +108 subtests passes. Documented exact candidate source and test manifests. Source publication is not activation or incident-causation proof. Ready for owner review; no lifecycle status changed by Episode.
<!-- SECTION:FINAL_SUMMARY:END -->
