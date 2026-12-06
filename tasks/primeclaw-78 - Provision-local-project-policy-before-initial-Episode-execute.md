---
id: PRIMECLAW-78
title: Provision local project policy before initial Episode execute
status: Done
assignee: []
created_date: '2026-12-01T07:00:00Z'
updated_date: '2026-12-06 16:42'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - src/prime-agent-plugin/asset-inventory.json
documentation:
  - docs/project-initialization.md
  - docs/evidence/primeclaw-78-episode-public-policy.md
modified_files:
  - docs/evidence/primeclaw-78-episode-public-policy.md
  - docs/project-initialization.md
  - src/prime-agent-plugin/extension-support/prime-claw-directory.ts
  - src/prime-agent-plugin/extension-support/project-initialization.ts
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - tests/project_initialization_extension.test.mjs
  - tests/task_episode_admission_extension.test.mjs
priority: p1
type: bug
ordinal: 162000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## Outcome
New task-native Episodes must receive the effective public project policy files they need before their first execute assignment, including when `.prime-claw/workflows` is intentionally local, ignored and untracked. A later ordinary canonical handoff must not fail solely because Git worktree creation omitted those static assets. Preserve project customizations and the Episode-owned policy snapshot rather than reading the primary/global policy at handoff time.

## Scope
Close the missing public-static-policy provisioning step in the existing Episode creation workflow using the existing project asset inventory. Keep this a small creation/workspace preparation change with proportionate validation. Preserve already-present Episode/codebase policy content, code basis, provider identity, resource bindings and existing recovery/delivery behavior. Do not overwrite tracked Episode assets with dirty primary files or generic templates. Copy only applicable allowlisted public static policy assets, never private `.prime-claw` state, ownership, locks, task clones/evidence, credentials, sessions or global-only assets. Optional primary-only workflows are not new per-Episode functional prerequisites.

## Evidence and boundaries
Published source `ee03e40308cada5616207692c6b30fbaca78dbb6` still prepares provider task evidence but has no inventory-backed static workflow provisioning before initial execute. Initialization intentionally excludes local `.prime-claw`; Git creation therefore misses untracked policy. Joe originally authorized a source-fix candidate in this Conversation's own isolated Episode, with Docker-only validation. Joe has now explicitly directed: "Fix the stupid test, finish your work and get this merged." This extends the approved work to the minimal Tier 1 source-builder permission/test-runner repair needed for the standard probe, its regression coverage, final review and merge/publication of the complete candidate to the recorded main integration branch when verified. Complete the normal task-native terminal lifecycle after the authorized merge. It does not authorize global plugin apply/activation, installation, restart, live UAT, OpenClaw Task10 repair/retry, or unrelated repository maintenance. Do not change default Git tracking policy, initialize/reconcile an active Episode, add stores/journals/receipts/replay APIs or promise exhaustive crash/history guarantees. The unrelated published PRIMECLAW-70 identity collision and legacy archive layout remain untouched; exact unique task operations are supported without that maintenance.

## Validation
Use disposable Docker fixtures and supported fake Orca/local-engine interfaces or temporary Git repositories. Prove production creation orchestration, not merely a copy helper: customized ignored/untracked workflow policy is available before the initial assignment; required handoff and execute remain usable; private state is excluded; existing Episode policy/code content is preserved. Cover both materially affected Orca and local creation paths and shared-provider regressions proportionately. No host tests, live OpenClaw/Orca/provider experiments or global installation.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A new task-native Episode receives its applicable effective project public static policy before initial execute assignment under the documented local/untracked policy setup; canonical handoff no longer fails solely because those files were Git-omitted.
- [x] #2 Provisioning follows the existing project inventory and preserves existing Episode/codebase policy contents and project customizations without copying private/runtime/provider state or changing code/provider/resource identity.
- [x] #3 Docker regressions exercise actual creation orchestration for both affected Orca and local paths, including customized ignored workflows, assignment ordering, handoff/execute completeness and preservation/exclusion cases; required Tier 1 validation is recorded.
- [x] #4 Publish a coherent isolated candidate branch and native task evidence for independent outcome-focused review. Leave primary-main integration, activation/restart/live UAT and terminal disposition for separate operator authority.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Extend the existing task Episode workspace-preparation path with a small inventory-backed public-policy provisioning step. Reuse the project destinations in `loadAssetInventory` rather than maintaining a second list or recursively copying `.prime-claw`. For a missing applicable Episode destination, use its effective source-project file bytes, including local customizations; preserve every existing Episode policy/code file. Do not substitute dirty primary content for tracked Episode files or generic templates for effective local policy. Keep global-only assets, manifests, ownership, locks, provider stores/evidence, credentials and runtime state out of this copy.
2. Invoke that step in the shared preparation used by actual Orca and local task creation, before reading/dispatching the initial execute assignment. Keep required execute/handoff policy usable; do not turn optional primary-only workflows into new Episode prerequisites. Use existing resource/path checks and ordinary creation errors for unusable required input, without a new state machine, receipt, replay interface, lifecycle gate or handoff fallback. Preserve existing code basis, provider evidence and same-resource recovery/assignment behavior.
3. Add focused Docker regressions at production task-creation orchestration, using existing fake engine/provider interfaces and disposable Git workspaces. For Orca and local paths, prove customized ignored/untracked workflow bytes exist before first assignment and subsequent handoff can load Episode-local policy; verify existing tracked/customized Episode files remain unchanged and representative private/runtime/provider files are not copied. Cover the shared-provider seam proportionately with existing regressions, not an exhaustive matrix. Run `scripts/test-tier1.sh --probe` after plugin changes and relevant focused tests only through the Docker tier-1 environment; record commands and actual results.
4. Update `docs/project-initialization.md` (and existing creation documentation only where needed) to explain creation-time public-policy copying, preservation of existing snapshots, and unchanged local Git-exclusion policy. Do not add a manual reconcile/init workaround or change default tracking.
5. Continue the same owned Episode under Joe's published authorization of 2026-12-06. Preserve the reviewed policy fix. Refresh only from published integration main, keeping original ownership baseRef/resources unchanged. Trace the actual source-builder permission failure and fix it narrowly by matching builder execution identity to the run-owned output, preserving mode0700, dropped capabilities, isolation and exact cleanup. Add a failing-before/passing-after regression.
6. Assess the confirmed baseline branch-local recovery fixture against the supported continuation surface; correct an obsolete expectation only, preserving supported recovery and assignment coverage. Run standard scripts/test-tier1.sh --probe to actual apply/check/RPC success plus relevant creation/provider/source-builder Docker regressions. Record exact commands/results/receipts and check AC3 only from passing evidence.
7. Publish coherent code/docs and exact native ticket content separately and promptly. Keep status In Progress. Report exact clean published heads and remaining limits for independent owner review; owner alone performs the authorized main merge and terminal lifecycle. No global apply/activation, installation/restart, live UAT, OpenClaw work or resource cleanup. Unrelated duplicate70/archive/task work remains untouched.

Current checkpoint: policy source/docs/creation regressions published at 959a4243. Integration main published 56ad3aff was merged into this same candidate branch for final verification; no ownership basis/resource change. Builder repair and validation are in progress; earlier evidence remains historical until superseded by actual results.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Creation-time public-policy slice: added inventory-backed missing-file provisioning at the shared task Episode workspace-preparation seam used by local and Orca before initial execute. Uses effective primary project bytes, preserves existing Episode policy, skips absent optional inputs, and excludes all non-inventory private/global state. Added documentation; orchestration regressions are being authored. Candidate Docker validation and independent owner review remain pending. No live activation or integration performed.

Candidate 959a42430f5f2ae175e73e34294fd02c89e668a9 published on SailorJoe6/prime-claw-primeclaw-78-episode-a70e5be6 (single code commit; base/integration target unchanged: ee03e40308cada5616207692c6b30fbaca78dbb6 / main). Changed files recorded natively. Docker evidence: docs/evidence/primeclaw-78-episode-public-policy.md. Five new actual creation-orchestration regressions pass (local/Orca, ignored execute/tracked dirty-primary preservation, excluded private/global policy, optional missing workflows, unusable source before assignment). Supported exact-tag default source-loader check passes with errors: []. Broader Backlog/Beads/provider suites: 144 passed, 1 failed; the same branch-local existing-operation recovery failure reproduces against unchanged base ee03e403. Standard scripts/test-tier1.sh --probe was attempted but stopped before candidate loading because the capability-dropped builder cannot iterate a host-user-owned mode-0700 output directory (synthetic Docker reproduction: PermissionError errno 13). This infrastructure issue was not changed. AC3 remains unchecked to expose that required standard probe gap; other criteria cover candidate source behavior/publication, not deployment. No status transition, main integration, global apply, restart, live UAT or cleanup. Independent outcome-focused owner review and disposition remain pending.

Owner authorization update: Joe explicitly instructed "Fix the stupid test, finish your work and get this merged." Continue the same Episode/resources, repair the demonstrated Tier 1 builder permission mismatch with a minimal tested change, rerun the standard probe plus relevant Docker regressions, publish code and native task evidence, and obtain final independent review. The owner may then merge/push the verified candidate to recorded main and complete the task-native terminal lifecycle. Previous source-only/no-merge hold is superseded for this work. No global activation/restart/live UAT or unrelated OpenClaw tracking fix is included. Source root cause evidence: capability-dropped root builder cannot traverse host-user-owned 0700 output; original receipt OSError and separate Docker reproduction errno13. Test the cause before repair; preserve isolation, never use privileged mode or blanket world-writable directories. Refresh the candidate against current published main 4effdd87aaddd5bb561ccb09bd717252e75f37c9 as needed without changing original ownership baseRef or resources.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Source-fix candidate published: 959a42430f5f2ae175e73e34294fd02c89e668a9. Shared task Episode preparation copies only missing inventory-allowlisted effective public project policy before first execute, preserves existing Episode snapshots and customizations, and excludes private/global state. Both creation engines have Docker orchestration coverage; 5 new regressions and exact-source plugin loader pass. Broader suite: 144 passed / 1 unchanged-base failure. Standard Tier1 probe cannot reach candidate loading due to the recorded builder directory-permission issue; AC3 remains open. Ready for independent owner review with those limits, not merged, activated or live-UAT accepted. Task remains In Progress under owner lifecycle authority.

Merged and verified on origin/main at 1740e1df026b4ac552f7844b079cca6cbc355d40. Initialization and Episode policy copy no longer edit Git info/exclude. Episode policy copy no longer rejects symlink sources. Docker Tier-1 source probe passed on the exact clean merged tree (run 20261206T164015Z-46752-02316611; network absent, teardown verified). Initialization and admission suites: 117 passed, 1 known baseline failure in branch-local Backlog existing-operation recovery. No activation or restart.
<!-- SECTION:FINAL_SUMMARY:END -->
