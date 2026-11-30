---
id: PRIMECLAW-77
title: >-
  Make failed task Episode startup recoverable without hard-coded lifecycle
  gates
status: Ready for Merge
assignee: []
created_date: '2026-11-29 18:59'
updated_date: '2026-11-30 15:21'
labels: []
dependencies: []
references:
  - REQUIREMENTS.md
  - src/prime-agent-plugin/extension-support/spec-episode.ts
modified_files:
  - tests/spec_episode_extension.test.mjs
  - docs/evidence/primeclaw-77-failed-startup.md
  - src/prime-agent-plugin/extension-support/episode-ownership.ts
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - .prime-claw/workflows/implement-task.md
  - src/prime-agent-plugin/workflows/implement-task.md
  - src/prime-agent-plugin/extensions/reviewed-plan.ts
  - src/prime-agent-plugin/extension-support/task-episode-cleanup.ts
  - src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md
  - tests/test_reviewed_plan_extension.py
priority: p1
type: bug
ordinal: 161000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator report from Prime Agent Pi PAPI-29 (evidence only; do not touch the live Episode). Operation `862d122c-4817-4dfc-927f-09cd37f1023b`, Orca run `2b59ff7b-5a4e-42d8-86ea-0c3c01f259a5`. A worktree was allocated, Prime Agent stalled at the daemon takeover prompt, and Orca reported `watchTimedOut`/`dispatch_failed`. After the daemon was made current, Joe removed all attached terminals and found zero saved or live sessions with that exact working directory.

The owner is stuck: retained launch IDs independently refuse same-operation launch, bind-only requires an existing session, and finalization rejects uncertain/non-active ownership. Keep launch and delivery history as evidence, not as policy vetoes. Put recovery decisions in the editable task-native workflow so the owning AI can inspect native facts and choose cleanup, retry, resume, or preserving evidence. Keep exact-resource identity and native operation mechanics intact; destructive cleanup and live actions still require the relevant operator authority. Do not replace these guards with another hard-coded recovery gate, automatic retry, or state machine.

Scope: Prime Claw task-native Episode recovery only. No Prime Agent source change, live PAPI-29 mutation, or global activation.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The affected launch, bind, and cleanup paths expose native worktree, session, Orca and delivery facts without using historical IDs or lifecycle labels alone to veto a recovery action chosen within operator authority. Missing sessions stay missing; uncertain delivery stays uncertain.
- [ ] #2 Editable workflows guide the owner to choose cleanup, retry, resume, or preserve evidence. Exact owner/resource targeting and native failures remain enforced by the operation mechanics; no duplicate initial assignment, automatic retry, or ownership-file hand editing is required.
- [ ] #3 In a disposable test, exercise a real startup failure after worktree allocation and before a durable session exists. Then demonstrate either recovery to a working Episode or authorized cleanup that clears the exact owner slot followed by a successful fresh startup. Verify the resulting resource identities, session and assignment behavior, and that unrelated resources are untouched. Do not use live PAPI-29 for the test.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Start with a disposable Docker regression using the exact-operation launch path, real Git/worktree allocation and an isolated launch failure before a durable session exists. Exercise the actual launch/bind failure path, not a prewritten ownership record alone. Capture the owner, operation, worktree ID/path, branch/HEAD, retained launch/run identity, native failure, and saved/live session and assignment observations. Include a separate untouched owner/resource as a control. Match the PAPI-29 failure boundary without using the live Episode.
2. Reuse the existing task-native launch, bind and cleanup operations in the Prime Claw plugin. Remove policy vetoes triggered only by historical launch IDs or lifecycle labels. Keep exact owner/task/operation targeting, Git and Orca identity checks, real conflicting resources, and native failures. Bind only an actual matching durable session, without sending an assignment. Let authorized retirement work for the exact failed allocation even when no durable session was created; remove only verified owned resources and clear only that owner slot after verified cleanup. Keep incomplete cleanup and uncertain delivery visible. Do not fabricate a session or relabel ownership to make a command pass.
3. Update the editable task-native workflow and affected tool guidance: the owner inspects saved/live sessions, messages and pending actions, and exact Orca worktree, terminal, automation and run facts. The owner decides whether to resume or bind without replay, explicitly retry when evidence rules out prior delivery, retire with operator authority, or preserve evidence when facts are unresolved. Keep launch history as evidence, not a veto. No automatic retry, replacement gate, extra recovery state, ownership-file hand edits, or Prime Agent changes.
4. In the disposable regression prove same-operation recovery with unchanged branch/worktree and exactly one initial assignment, or authorized exact retirement followed by a successful fresh operation with one durable worktree-rooted session and one initial assignment. Verify no replay on bind-only, no action on a foreign or changed target, and no changes to unrelated owner entries/resources. Run the focused Episode regressions and required Docker tier-1 probe; report exact before/after identities and observed outcomes.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Execution slice 1: establish the failed startup boundary in a disposable Docker test. Exercise the real allocation and launch/bind code with a fixture launch that fails before a durable session exists. Capture exact worktree, launch and session facts and confirm the unrelated owner is untouched. Recovery behavior remains for the next slice.

Slice 1 published in 44c164129b2ff20ce223ced778b523d883fdb127: added the real Git/Backlog allocation and binding-timeout test using a simulated Orca launch with no attached terminal or matching session. The exact owner record retains automation/run and worktree IDs, branch and HEAD; bind-only rejects a missing session without replay. Unrelated owner/branch/HEAD are unchanged. All five focused cases passed in the offline Tier-1 Docker image. Broader Episode suite still running at the reporting boundary. No production recovery change or live PAPI-29 action. Next: implement owner-selected recovery and extend this fixture through successful recovery; no acceptance criteria checked yet.

Broader suite completed after the initial focused result: full spec_episode_extension.test.mjs in the same offline Tier-1 Docker image: pass 344, fail 0, skipped 0.

Slice 2: use the exact existing-operation launch, only after the owning Conversation establishes no prior delivery or conflicting live launch from native evidence. Preserve failed launch evidence before writing a new attempt. Extend the real Git/Backlog fixture through one controlled successful assignment without changing the operation or worktree. Retirement is not part of this slice.

Slice 2 published as a824b1d5020e1be327cbc12d2f813f09f58a6978. Explicit owner-selected existing-operation launch now treats persisted launch IDs as evidence, not a launch veto. It preserves failed IDs and uncertainty in priorLaunches, retains exact identity and native session/terminal conflict checks, and does not retry automatically. The disposable Git/Backlog test with simulated Orca recovers the same operation/worktree/branch/HEAD, binds a durable fixture session with one initial execute assignment, declines wrong operation and changed worktree identity, and leaves unrelated resources unchanged. Focused Docker: 5 passed. Full Episode Docker suite: 344 passed, 0 failed, 0 skipped. Isolated source-loader Docker checks (uvx --from pytest python -m pytest tests/test_reviewed_plan_source_loader.py -q -m container): default loader passed; native cross-worktree REPL failed at native_observation_entry.mts:431 because handoff details.delivery was absent. Not attributed; no baseline comparison. scripts/test-tier1.sh --probe could not start without the source selector .env. Exact retirement and live Orca are unverified. No live PAPI-29 action, activation or Prime Agent source change. Unblock review by determining whether the native REPL failure reproduces on the pre-slice baseline and obtaining a verified Tier-1 source selector for the full probe.

Slice 3: prove authorized retirement of the exact unbound allocation with real Git/Backlog, then a separate fresh startup with one initial assignment. Keep native worktree, terminal and session collision checks; use Orca history plus existing task notes instead of duplicating launch history in ownership. Compare the same cross-worktree check offline using a pinned identical source image.

Slice 3 published as 84a9b8ef9bc11de2cb5b12b7a95446f47fa21279. The disposable real Git/Backlog and simulated Orca fixture retires status-regression-operation at its exact original HEAD after a pre-binding failure: refuses a changed Orca identity, an unbound saved session, and an unowned terminal, and retains ownership on native worktree removal failure. Explicit verified cleanup removes the exact failed worktree, nested clone and branch and clears only its owner slot. Separate fresh-fixture-operation creates a different worktree and branch at the same base, binds one durable worktree-rooted session and delivers one initial assignment, without changing the foreign owner/worktree/branch/session. Same-operation recovery remains covered. Removed priorLaunches in favor of native history and existing task notes. Docker Episode tests: 345 passed, 0 failed, 0 skipped. Default source loader passed. Native cross-worktree REPL fails at native_observation_entry.mts:431 (details.delivery.first) on both 44c164129b2ff20ce223ced778b523d883fdb127 and candidate with the identical offline source image sha256:ccb680ca283850165e604b6913b4800bf6db5e814aeb458b48cf9168fb34cde0; cause not established. Full scripts/test-tier1.sh --probe did not start: missing source-selector .env; configure verified PRIME_AGENT_SOURCE via .env or TIER1_ENV_FILE. No live Orca validation, PAPI-29 action, merge, activation, restart or Prime Agent source change.

Slice 4: exact operation arguments select launch or bind; ordinary active reuse stays separate. Reuse the disposable startup fixture to prove a retained label does not veto same-session binding, explicit launch still refuses existing session/terminal resources, and no second assignment occurs. Validate the exact candidate in Docker and attempt documented Tier-1 source mode.

Slice 4 published as 74897958a321ea6d7ef2bdb7aa236ee1dca21d59. Exact operation arguments now select native launch or bind without the provisioning/uncertain-only veto or active-label reuse shortcut; ordinary active reuse remains unchanged. The disposable real Git/Backlog and simulated Orca regression binds the same durable session from an inactive-labeled fixture record, binds again under active and returns native message evidence, and rejects explicit launch against the existing session/terminal. Wrong operation, changed worktree identity and unrelated resources remain covered; exactly one initial assignment. Docker Episode suite: 345 passed, 0 failed/skipped. Full scripts/test-tier1.sh --probe passed in source mode using a dedicated TIER1_ENV_FILE and independently verified cwd-fix-v0.9.8-r1 source (tag object, commit, tree, HTTPS remote, lockfile); runtime network absence and teardown verified. Run 20261129T194102Z-36358-ab43892a; manifest repository content SHA-256 36eaff4b38c64ab6abb923c6c259ce77c826edb056bc27b195d547f5db409aa8 matched the tested precommit worktree. Default source loader passed; the separate native cross-worktree REPL test still fails at native_observation_entry.mts:431 (details.delivery.first), matching the prior baseline in the same image. No live Orca validation, PAPI-29 mutation, merge, activation, restart or Prime Agent source edits.

Slice 5: distinguish separately authorized cleanup-only retirement from relaunch or fresh assignment. In the disposable retirement-only case, establish exact current quiescence and non-runnability while keeping historical delivery unknown; verify retained evidence, no new dispatch or allocation, and unchanged foreign resources. No new production gate or history store.

Slice 5 published as 93a3359f4de50132ffb8b37d1a2b38ff447d7c5c. Editable oversight and startup guidance now distinguish separately authorized cleanup-only retirement from relaunch, replay, or fresh assignment. Present quiescence, non-runnability, and exact identity must be established; watchTimedOut with an unobserved dispatch_failed and terminal snapshot does not prove nondelivery. The disposable real Git/Backlog and simulated Orca case removed only the exact failed allocation and launcher, kept the foreign owner/worktree/branch/session and published task unchanged, retained simulated run history with delivery explicitly unknown, and made no new allocation, dispatch or assignment. No production gate or history store was added. Offline Docker Episode suite: 346 passed, 0 failed/skipped. Source-mode Tier-1 probe passed with network absence and teardown verified; run 20261129T195058Z-69694-837f83a7, repository SHA-256 0bd5b31a0b7a331c7ca0d4f4e89ce1c918ca38add22b0783f1ec6d5717461521 matched the tested worktree. The prior baseline-matched cross-worktree REPL failure was not rerun; live Orca and live PAPI-29 were not accessed or validated. No merge, activation or restart.

Slice 6 owner review: preserve the bound Orca primary and owned terminal set on exact session rebind, prove foreign shell cleanup refusal, report launch binding without inferring assignment admission, and run isolated native explicit-session zero-send rebind and Docker checks. Keep cleanup-only semantics and internal active reuse unchanged.

Slice 6 published as 40d1a7cc4eba262f086238584e12a224f5901b52. Exact session rebind requires the originally bound Orca primary and preserves the owned handles; a first bind claims only its verified primary. Disposable Git/Backlog tests with simulated Orca rejected a substitute primary, preserved owned handles, left an unrelated shell outside ownership, and proved that shell still blocks finalization. Public Orca launch now reports observed run and session/terminal binding without claiming initial assignment admission. Editable guidance distinguishes public admission from unchanged internal active reuse. Cleanup-only evidence is unchanged. Offline Docker Episode suite: 346 passed, no failures or skips. Source-mode Tier-1 probe 20261129T195759Z-92634-ffad2521 passed with network absence and teardown verified (repository content SHA-256 4c33afbd7029619fc572016e0f594f099c5b69a0f454e316e7c022e3b03e544d). Explicit sessionId replaces launch syntax in test_native_same_operation_creation_recovery_and_session_binding. Dedicated Docker run 20261129T195802Z-92593-2afd6d0a failed before reading fixture proof: probe teardown found a remaining launch wrapper process after reporting the isolated daemon stopped; native zero-send proof remains unverified. Reproduce with the verified source TIER1_ENV_FILE and uvx --with pyyaml --from pytest python -m pytest tests/test_reviewed_plan_extension.py::test_native_same_operation_creation_recovery_and_session_binding -q -m container. The separate baseline-matched cross-worktree REPL failure was not rerun. No live PAPI-29 access or mutation, merge, activation, restart or Prime Agent source changes.

Fixture-only follow-up published at 8f76a6136bd18cb191cc0f752483ff8e7c7ff837; production files are byte-identical to 40d1a7cc4eba262f086238584e12a224f5901b52. Source-mode disposable Docker run 20261130T150037Z-86318-df9da828 passed with real Orca and the Prime Agent daemon. It observed one initial assignment and one durable user message. Explicit session rebind preserved the original bindings and performed no send or publication. Teardown closed the exact fixture launch tab, confirmed its wrapper exited, returned zero, and verified the container was absent. The exact applied fixture patch SHA-256 was d35df5d2410e920c2b6249cb0692183f93c890fa843635098d1d4b77e5704954; the pre-note worktree matched the run manifest and the published fixture blob is 5fd50c5aa15017a910d6eac3ad7e7d25edbb5c16. The diagnostic was not rerun. The separate baseline-matched cross-worktree source-loader failure at native_observation_entry.mts:431 (details.delivery.first) remains unresolved. No live PAPI-29 access or validation.

Owner review withdrew readiness for 974b678560d4e64d2333ff56775542c5f1a9f3d3. Offline Docker, exact candidate plus disposable test-only input: a shell already attached before exact same-operation relaunch was added to terminalHandles; expected it to stay unowned. Revise terminal ownership only and cover cleanup preserving the pre-existing shell. Native zero-send proof stays tied to its earlier tested revision; no live recovery or maintenance.

Relaunch terminal ownership candidate fa2bc6ddf697034e7573452162e6c2d085f572c2, based on 974b678560d4e64d2333ff56775542c5f1a9f3d3. Exact same-operation relaunch excludes handles already attached and unowned before launch. Disposable real Git/Backlog with simulated Orca recovered the same operation, worktree, branch and launch/session binding with one initial assignment; the pre-existing plain shell stayed outside terminalHandles, repeat bind preserved the owned handles without another assignment, and cleanup refused the foreign shell without closing it or changing ownership. Focused offline Docker: 7 passed; full Episode Docker suite: 346 passed, no failures or skips. Source-mode Tier-1 probe 20261130T151752Z-85692-7d37fd70 passed, network absence and teardown verified; repository content SHA-256 51fc6b57f042b6f84f6cf7963e60d2590379717d1c0d5b8e379f42de06313b6f matched the tested worktree. Prior native zero-send proof remains tied to the exact fixture published at 8f76a6136bd18cb191cc0f752483ff8e7c7ff837; it was not rerun and does not validate this revision. The separate baseline-matched cross-worktree source-loader failure at native_observation_entry.mts:431 (details.delivery.first) remains unresolved and was not rerun. No lifecycle change, live PAPI-29 access, merge, activation, restart, or Prime Agent source changes.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Owner-review candidate for exact same-operation relaunch keeps pre-existing unowned shells out of terminalHandles. The disposable regression proves the shell remains attached when cleanup refuses it. Focused and full offline Docker tests and source-mode Tier-1 passed. Earlier native zero-send proof and the unresolved baseline-matched cross-worktree loader failure remain separate.
<!-- SECTION:FINAL_SUMMARY:END -->
