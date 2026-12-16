---
id: PRIMECLAW-85
title: Accept canonical repository context for task Episode finalization
status: In Progress
assignee: []
created_date: '2026-12-16T18:16:00Z'
updated_date: '2026-12-16T18:32:00Z'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
priority: p1
type: bug
ordinal: 169000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Remove only the lexical ctx.cwd equals canonical project-root veto in task Episode finalization. Joe authorized this narrow direct blocker fix after the owning DGX Setup Conversation accepted the finding for merged Done TASK4939 and closure TASK4931. A physical rename with a safe symlink alias, or a harmless repository subdirectory, must not block exact owned cleanup. Keep canonical Git-root derivation and all existing exact owner/task/resource/integration/common-dir/runtime/publication protections. No live cleanup, replay, installed asset change, activation or historical recovery is authorized.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Safe project-root symlink aliases and harmless repository subdirectories reach supported finalization successfully in disposable fixtures.
- [x] #2 Only the lexical cwd equality gate is removed; existing wrong owner/task/branch/worktree/setup/busy/dirty/protected integration-ref refusals remain covered.
- [ ] #3 Run Docker-only candidate validation including Tier 1, and stop with a committed candidate for independent review before code push or Done.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Remove only the lexical finalization cwd equality guard. 2. Add supported-path disposable alias and subdirectory success cases and exercise existing identity/refusal coverage. 3. Run Docker Tier 1 and focused native checks; record true prerequisites and failures. 4. Commit exact-scope candidate and stop for parent-managed independent review; no candidate push, Done, live cleanup or activation.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Bound direct main checkout /home/sailorjoe6/Code/prime-claw at 8a19a276a6a81b834ae81ff0a24185321ae5de49. Canonical Git metadata lists only this primary checkout. Primary ownership has no PRIMECLAW-85 collision; three foreign records are preserved. Code and independent task clone were clean. Task clone safely fast-forwarded to current published history before search; stale duplicate PRIMECLAW-70 warning disappeared. Groma is unavailable and not needed for this narrow fix. Parent holds code publication and Done pending independent review.

Candidate 8871f9827b3d1c970d838950bf735c16a9cbd672 on direct main; base 8a19a276a6a81b834ae81ff0a24185321ae5de49. Production change removes exactly the three-line lexical cwd/root equality veto from finalizeTaskEpisodeCleanup. Canonical Git root, root-scoped exact ownership, integration and cleanup checks remain unchanged. No missing genuine repository identity check was needed for this failure: cleanup still resolves the registry at canonical Git root and verifies the recorded worktree in that repository, exact owner/task, integration target and downstream resources.

Disposable fixture evidence (.test-results/primeclaw-85-99a6e06a942f/): baseline-red.log reproduces both alias and subdirectory refusal with old source. Candidate focused-cleanup.log passes all 164 tests (60 top-level; no skips) in existing immutable Tier-1 image sha256:ff3f1436381cfce42697fdf8a0b2013f43c50c4348893c1d157670c31b93f723, Node v22.23.5, --network none, read-only candidate snapshot, tmpfs runtime and no live services. New registered finalize_task_episode cases use real Git root/branch resolution, production ownership store and cleanup adapter with fixture Orca/session transports; confirm exact resources removed and foreign owner unchanged. Added wrong owner/task subdirectory and wrong Orca setup refusals. Existing busy/dirty/worktree/head/integration-ref protections pass. Exact Docker commands are saved in commands.txt. Initial snapshot permissions caused EACCES before tests; normalized only disposable snapshot permissions and reran. This focused Docker run is NOT a full Tier-1 installation/probe pass.

Required post-source-change scripts/test-tier1.sh --probe exits 1: missing .env (set exactly one supported selector). No selector/CA input is known. Known /home/sailorjoe6/Code/prime-agent is clean main 2d24ad4e, not the supported annotated cwd-fix-v0.9.8-r1 release; it was not selected, modified or built. Parent confirmed no approved selector is available. No CA test ran, so CA availability is unknown, not a demonstrated failure. Host python3 -m pytest tests/test_reviewed_plan_extension.py -q failed because pytest is not installed. uv run --with pytest --with pyyaml python -m pytest tests/test_reviewed_plan_extension.py -q passed 10 static tests and skipped 10 container tests as intended; no host plugin apply/check/probe ran. git diff --check passed.

Review hold: candidate code is committed locally only, not pushed. Task stays In Progress, AC3 incomplete because full Tier1 is blocked. Parent owns independent review and any later code publication/Done decision. No live historical cleanup/replay, installed assets, ownership/Orca registries, external apps, services or global activation changed. After review and successful prerequisites, publication remains separate from any explicitly authorized accepted-main global apply/check, coordinated full restart and owner/Episode/ordinary-session UAT; no activation is authorized here.

Additional validation requested by parent while candidate is under independent review: existing documented source-loader regression passed, without changing candidate source. Command: uv run --with pytest --with pyyaml python -m pytest tests/test_reviewed_plan_source_loader.py::test_reviewed_plan_loads_with_default_source_loader -q -m container --basetemp=.test-results/primeclaw-85-99a6e06a942f/source-loader-pytest. Result: 1 passed in 4.85s, exit 0. Normal default Docker build path (no SOURCE_LOADER_IMAGE shortcut) verified required supported fork tag cwd-fix-v0.9.8-r1, annotated tag object 8ca4d5c39b7c738f71b5c86422ea46394c3d0558, commit a1faacd53ac4473a75de1d434afaf50945c2f647, tree and lockfile identities. Image: sha256:b95b8b7191796c1b54b89e9e7d4b5c64d11fa08a752cb3390c08176e3dfcc2f7. Offline default-loader errors=[], expected reviewed-plan and handoff lifecycle tools registered; loader and exact cleanup status both exited 0. Evidence: .test-results/primeclaw-85-99a6e06a942f/source-loader-pytest/test_reviewed_plan_loads_with_0/ and source-loader-pytest.log. No CA selector was used or required for this successful additional route. Absence of an optional CA bundle is not itself a blocker; trust input is needed only if an actual TLS failure establishes that prerequisite.

This is ADDITIONAL default-source-loader evidence, not full Tier1 install/probe equivalence. Full scripts/test-tier1.sh --probe and shared pytest-container/test-all route still require a host selector pointing to an independently verified eligible existing supported fork checkout; current read-only selector discovery found none. No selector, host checkout/tag, global environment or installed asset was created/changed. Source remains exact candidate 8871f9827b3d1c970d838950bf735c16a9cbd672, clean and unpushed; task remains In Progress with AC3 uncompleted pending the fullTier1 prerequisite and parent review/publication decision.

Full required Tier1 was attempted with a disposable supported source selector after parent clarified ordinary isolated test-setup authority. Candidate source stayed 8871f9827b3d1c970d838950bf735c16a9cbd672, independently reviewed with no material defect per parent. Current documentation requires source cloning inside Docker rather than on host. A temporary offline Docker build cloned a clean dependency-only checkout from the previously documented exact source-loader image; exported no node_modules/dist to an owned /tmp source input. Independent read-only checks matched public fork remote, annotated tag type/object 8ca4d5c39b7c738f71b5c86422ea46394c3d0558, peeled commit/HEAD a1faacd53ac4473a75de1d434afaf50945c2f647, tree 5301c70d9c9d74e474ccaf258fdd3c8de982c52f, lockfile SHA256 3e80422bb281cf9395937ef12bf43d038d92d92bf1f3f70596b63d5a3af2de74 and build-ID tag cwd-fix-v0.9.8-r1. Initial local Docker-reference syntax and image-user ownership command errors were corrected without network/credential retry; setup logs and temporary setup Dockerfile are preserved in .test-results/primeclaw-85-99a6e06a942f/. No existing host checkout/tag, operator .env, global configuration or source bytes changed.

Command: TIER1_ENV_FILE=/tmp/primeclaw-85-tier1-js1mcsnr/source.env scripts/test-tier1.sh --probe. FAILED exit 1 after 18.34s, before install/apply/check/probe. Canonical evidence: .test-results/20261216T183007Z-1314833-d1996f07/tier1/manifest.json and source-build.json. Failure codes: source builder failed during initialization (category=OSError, outcome=error, rc=none); builder-failed; source builder failed during builder-container-wait (category=BuilderError, outcome=exited, rc=1). release=null, no runtime image/allocation. The sanitized native diagnostic does not provide errno or raw exception. Source inspection localizes initialization to output-directory access/creation, before build-and-pack; root cause is not proven. The builder creates its mounted source-release output with mode 0700 while container capabilities are dropped, which is a concrete permission boundary worth a separately scoped diagnosis, not authority to relax it or modify this candidate. No TLS/npm work was reached; optional CA absence is NOT the blocker. No automatic fullTier1 retry or fixture modification was attempted.

Manifest proves exact clean candidate source, supported dependency HEAD, equal dependency before/after inventories, clean/absent source builder b7f9b692be074dc85cd0cf5f78ff67f0f5a6acd03b42423cc496a9247927a4af, and clean/absent runtime state (never allocated). Exact export container 73cc741a32a19873551361b1a46afc31f96e2a2c59af58cea47e849d3cb26133 was removed/independently absent. After receipt verification, removed only owned temporary /tmp source/selector/build context and created export image sha256:1441c39833feebfa392877fb1bc7222ec3a513b775ab85ffa24d9736403994ee. Retained the test-added local alias primeclaw-85-source-export:99a6e06a942f on the pre-existing verified source-loader image b95b8b71: it is now that shared image’s only tag, so untagging via docker image rm could remove the pre-existing image. No Docker prune or shared-image deletion. Required fullTier1 remains FAILED, not replaced by the successful 164 cleanup fixture tests or additional loader regression. Task In Progress, AC3 incomplete; source publication/Done still held for parent test disposition. Before this checkpoint, inspected and safely fast-forwarded unrelated PRIMECLAW-84 task-history descendants eb208→e678→787c with selected PRIMECLAW-85 unchanged. Next action: parent decide narrow validation-infrastructure disposition; no live historical cleanup or activation authorized.
<!-- SECTION:NOTES:END -->
