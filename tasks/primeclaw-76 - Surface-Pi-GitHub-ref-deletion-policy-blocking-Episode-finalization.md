---
id: PRIMECLAW-76
title: Recover Episode cleanup when upstream branch deletion is blocked
status: In Progress
assignee: []
created_date: 2026-11-25 13:36
updated_date: '2026-12-12T17:37:00Z'
labels: []
dependencies: []
references:
  - >-
    https://github.com/SailorJoe6/prime-claw/blob/d61702f642c75ce72aa2bb80ea166388d071ab89/tasks/primeclaw-75%20-%20Diagnose-task-Episode-cleanup-refusing-a-runtime-reported-idle.md
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - src/prime-agent-plugin/extension-support/task-episode-cleanup.ts
  - src/prime-agent-plugin/extensions/reviewed-plan.ts
  - tests/spec_episode_extension.test.mjs
  - src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md
  - REQUIREMENTS.md
documentation:
  - docs/project-initialization.md
modified_files:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - tests/spec_episode_extension.test.mjs
  - docs/conversation-driven-episode-oversight.md
  - src/prime-agent-plugin/extension-support/task-episode-cleanup.ts
  - src/prime-agent-plugin/extensions/reviewed-plan.ts
  - src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md
  - REQUIREMENTS.md
  - tests/reviewed_plan_extension.test.mjs
priority: p1
type: bug
ordinal: 160000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## Intended outcome

When the push to delete a merged Episode’s upstream branch is rejected, Prime Claw reports the refusal, what cleanup already removed, what remains, and what it could not verify. The owning Conversation decides how to handle the remote branch: retain it, or remove it separately through an authorized route permitted by repository policy (for example, GitHub CLI where permitted). Prime Claw verifies the resulting branch state and resumes cleanup of the same Episode without repeating completed steps or bypassing the hook.

Pi’s repository exposed the issue (PAPI-8); the recovery is not Pi- or GitHub-specific. Reports for PAPI-47/54/55/45/33/21 record partial cleanup: runtime or saved records and, where reported, the task clone were removed before the push refusal, while ownership, worktree, and refs remained. Treat these as per-Episode evidence, not assumptions about other Episodes.

## Required behavior and boundaries

- For the exact merged, published Done Episode, support an explicit choice to retain the upstream branch at its verified head, or verify that the exact configured upstream branch was removed separately. In either case resume without trying another remote deletion. Keeping the upstream branch does not require keeping the local branch; handle the exact local branch under the existing cleanup checks and report its disposition. Do not treat an unreadable remote or a changed branch head as verified absence, or choose retention silently.
- Use ordinary NONFORCED Orca worktree removal, without delete-branch. Do not use --force, bypass hooks, use an escape environment variable, alter guard configuration, force client disconnection, or edit/adopt raw registries. Prime Claw plugin/container/scripts and supported public interfaces are the implementation surface; Prime Agent source and global installed support files are not.
- Before avoidable task-clone, runtime, or saved-record deletion, perform the actual available known-removability checks for the chosen operation. Preserve exact owner, operation, task, requested head, integration/main and publication facts, quiescent root and proven descendants, attachment and foreign-terminal identity checks, and all local/upstream ref-drift checks. Keep semantic terminal/publication judgment in the normal owner workflow. Orca has no dry-run: do not promise atomic preflight, race-free removal, or rollback.
- Keep actionable policy-blocked diagnosis for deletion paths. Report the exact refusal and stage, actual observed removed/remaining resources, each branch’s verified disposition, and incomplete or unavailable observations truthfully in the normal tool result. Do not claim full resource removal when refs are intentionally retained or later stages refuse.
- A later refusal preserves ownership and every remaining resource. Continue only the same exact owner/operation/task/head binding from freshly observed partial state when safe, recognizing already absent resources without recreating sessions or resources. Preserve normal ownership lifecycle and close the unchanged owner entry only after the requested retirement is verified. Add no cleanup progress store, receipt framework, generic backup/governance framework, or forced recovery.

## Confirmed recovery clarification

The owner may explicitly choose upstream retention on the first finalization call, without first attempting deletion. Verify the exact configured upstream branch remains at the expected Episode head, then retire the other owned resources under the normal checks. Never infer retention from a refusal or choose it silently.

The agent may try GitHub CLI (`gh`) or GitLab CLI (`glab`) to remove the exact configured remote branch after a rejected Git deletion push when existing authorization covers deletion and repository policy permits that route. No additional approval is required in that case; otherwise stop and ask. This is owner-guided use of supported external CLIs, not an automatic fallback inside the finalizer. After CLI deletion succeeds, independently verify exact remote-ref absence and resume finalization without another deletion push. CLI failure or uncertain delivery requires inspection, not a blind retry or a policy bypass.

## Separate defects and authority limits

PAPI-64 failed at exact saved-session deletion confirmation after two descendants were removed, five remained, and the task clone was gone. That confirmation defect is separate: do not silently repair it here or assume a daemon cause. Its evidence may inform a separate small proposal for disagreeing deletion evidence and remaining exact descendants. Retain-refs mode does not resolve independent real identity gaps; P39/P78 old-identity blockers and P58/P23 unproved-client/foreign-PTY cases remain protected.

Validate with disposable guarded-remote, Orca, and session fixtures only. Never re-run a live historical finalizer to reproduce. This authority covers design, normal planning, and conditional isolated implementation when semantically ready, stopping at a reviewable candidate. It grants no merge, release, global activation/install, restart, or live historical cleanup. Report the actual next safe activation boundary separately from source publication.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A disposable upstream-deletion push refusal reports the original error and stage, the actual partial cleanup, and what remains or is unknown. Preserve the observed Pi example without making recovery depend on Pi, GitHub, or hook-specific parsing.
- [ ] #2 After an upstream deletion refusal, prove both owner choices for the same exact merged, published Done Episode: verify the upstream branch is deliberately retained at its expected head, or verify it is absent after separate authorized removal. Resume without another deletion push or recreating removed resources. Use nonforced Orca worktree removal without delete-branch; verify and report the local and upstream branch dispositions separately and close ownership only after verified cleanup. Unknown or drifted refs must not be treated as resolved.
- [ ] #3 Available known-removability checks run before avoidable task-clone/runtime/saved-record loss. Disposable cases prove ref drift, foreign terminals, attachments, busy/current work, or changed exact identity refuse before that loss, while all existing owner/operation/task/head/integration/publication/quiescent-descendant guards remain effective. No atomic preflight or rollback is claimed.
- [ ] #4 A disposable late-refusal/partial-state case truthfully reports actual effects and remaining resources, retains ownership on incomplete retirement, and supports safe continuation of the same exact observed binding without recreating sessions/resources or introducing a progress-store/receipt framework. Missing evidence is not reported as absence.
- [ ] #5 Tests and editable owner guidance cover both recovery outcomes after a blocked upstream deletion, protected identity/liveness/ref-drift cases, and honest partial continuation. PAPI-64 saved-session-confirmation repair and real unproved-client/foreign-PTY identity gaps remain separate; no live historical cleanup, global installed edit, activation, restart, or release is performed.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Extend the existing cleanup path, not a second finalizer. In `extensions/reviewed-plan.ts`, pass one optional upstream disposition through the tool schema, `TaskEpisodeCleanupParams`, `runTaskEpisodeCleanup`, and `finalizeTaskEpisodeCleanup`/`CliTaskEpisodeCleanupAdapter`: normal deletion (default), explicit retention, or verification of separate removal. Retention may be chosen on the first call. Keep merged/published Done eligibility, authorization, and the choice in editable owner guidance; code performs only narrow exact-resource checks and the requested native operations. Do not add deterministic task reconciliation, iterative plan revision, or coded substitutes for owner reasoning. Do not change abandonment or failed-allocation policy or borrow the merged-retention choice for them.

2. Resolve the exact configured upstream before destructive cleanup. Reuse `configuredUpstream`, fetch/push destination agreement, integration-upstream protection, and `remoteHead`/`ls-remote` readback. Retention requires the expected Episode head; separate removal requires a successful exact lookup with no matching ref. Neither mode sends a deletion push, including indirectly from `removeBranch`. Unknown, malformed, ambiguous, or drifted observations stop the operation. Preserve the ordinary deletion path's expected-head lease and refusal text; no hook-specific matching or policy bypass. Keep resolved identity invocation-local through branch/config loss; a later call that cannot freshly establish identity reports that limit instead of guessing or adding persisted recovery metadata.

3. Run available checks before avoidable task-clone/runtime/saved-record loss. Reuse exact owner/operation/task/head/integration checks, nested task-history inspection, Git worktree registration/lock and full dirt checks (including ignored submodule dirt), Orca worktree/setup/head identity and foreign-terminal checks, and exact root/proven-descendant idle, attachment, action/queue and scheduler checks. Recheck at mutation boundaries. Where safe, perform the selected upstream action/readback before clone/runtime deletion, so a known deletion-push refusal need not first destroy those resources; adapt the current upstream-removal runtime-absence prerequisite to require the same freshly proven exact idle runtime instead, without weakening liveness or identity checks. This is the actual authorized deletion, not a probe. Retain honest partial-failure handling because later operations can still refuse; no atomic preflight, race-free removal, rollback, or claim that every Orca blocker can be predicted.

4. Separate worktree removal from branch retirement. Replace the cleanup adapter's current forced Orca call with `orca worktree rm --worktree id:<recorded-worktree-id> --json`, without `--force` or `--delete-branch`. The selected local CLI's current public `worktree rm --help` documents both flags as optional and branch preservation on branch-choice-capable hosts; older hosts retain their existing branch policy. Use that supported nonforced path and validate its behavior with disposable fixtures on the intended supported host; do not infer all hosts preserve branches from local help, add capability discovery, or try a live Episode to find out. Inspect actual results and local/upstream refs independently. Remove only a remaining exact local branch with the existing expected-head compare-and-delete after worktree absence; retaining the upstream must not trigger remote deletion from this step. Retain Git-local nonforced removal and all exact-resource checks. Skip only resources proven absent; never recreate a runtime or clone during continuation.

5. Report actual effects through the existing tool result. Update `TaskEpisodeCleanupResult` and registered success/error text so retained upstream refs are not described as all resources removed. Include the failing stage and original refusal, fresh observations of owned resources and the nested task clone, local and upstream branch dispositions, and any unavailable verification. Reuse existing inspection/session evidence and add only the result fields needed for these facts; do not build a separate inventory or reporting subsystem. The current error path only attaches the initial resource snapshot: replace that stale-only report with fresh bounded observations without letting an inspection error mask the original failure. Distinguish an action attempted from verified absence; do not silently turn nonzero Orca delivery into unqualified success. Preserve the unchanged ownership entry on incomplete retirement. Verify the selected upstream end state and all requested resource retirements before deleting only that exact owner entry. A later call observes the same binding afresh and skips proven completed steps; no progress store, receipt framework, recovery state machine, or resource recreation.

6. Update `src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md` and REQUIREMENTS.md P17 to explain initial explicit retention, separate-removal verification, honest partial results, and when to stop. After a rejected Git deletion push, owner guidance may direct the agent to use `gh`/`glab` for the exact configured remote branch when existing deletion authority and repository policy permit; otherwise ask. This is not automatic fallback in the finalizer. Independently verify absence after CLI success, then resume without another deletion push; inspect failed or uncertain delivery rather than blindly retrying. Keep PAPI-64 saved-session-confirmation repair, real unproved-client/foreign-PTY identity gaps, and live historical cleanup outside this task.

7. Extend the existing cleanup transport, finalizer, and registered-tool cases in `tests/spec_episode_extension.test.mjs` (and related tool/schema assertions where affected). Use disposable guarded remotes, Orca command fixtures, and session trees. Cover upfront retention; a rejected deletion followed by each explicit recovery choice; successful separate removal with zero subsequent deletion pushes; failed/malformed/drifted readback; early lock/dirt/foreign-terminal/attachment/busy/changed-identity refusal before avoidable record loss; nonforced removal with local branch preserved or already absent; late refusal and delete-then-nonzero with truthful observations/ownership retained until verified; and same-binding continuation without recreation. Preserve Backlog/Beads, non-main integration, descendant, abandonment, and failed-allocation regressions. Replace forced-removal expectations only in the affected cleanup path. During authorized implementation, run the relevant regressions through the repository's Docker harness and `scripts/test-tier1.sh --probe` after plugin-source changes. Stop at a reviewable candidate: publication does not authorize merge, release, user-global installation, restart, or historical cleanup. Report the next separate acceptance/activation boundary.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Execution slice 1: improve cleanup failure reporting only. Record the failing stage, fresh resource and nested task-history observations, original refusal, and unavailable evidence without masking the error or retrying. Leave upstream retention/separate-removal options, early checks/reordering, and nonforced Orca retirement for subsequent slices. No live cleanup or activation. The linked checkout lacks deps/backlog/dist/backlog; the installed native backlog 1.55.3 is available and used for exact task authoring.

Slice 1 published for owner review (task remains In Progress; no acceptance criterion marked complete).
Code: 4e57b7dd4d2bf8dc54a9d14a7e9a52a5bc7f056f, pushed to origin/JLanders/prime-claw-primeclaw-76-episode-4b1645c2; git pull --rebase reports already up to date and git push reports everything up to date; code checkout clean. The code change adds factual failure-stage reporting, fresh read-only resource/nested-task-history readback, explicit unavailable diagnostics, and lastVerifiedResources labeled historical. It preserves the original refusal and unchanged ownership, stops later removals, and adds no retry/progress store. Regression cases cover deletion refusal, delete-then-throw, unavailable readback, changed refs, nested-clone readback and registered-tool serialization.
Validation: scripts/test-tier1.sh --probe PASS using an independently verified clean cwd-fix-v0.9.8-r1 source copy (clone made inside Docker; no upstream checkout edits). Evidence: .test-results/20261212T170944Z-40897-455bb5a1/tier1/manifest.json. The initial probe encountered source-path symlink rejection; using the canonical source path fixed that. A subsequent concurrent build had an unavailable iid; the isolated sequential probe passed after competing builds ended. No TLS or safety checks bypassed.
Regression command: uv run --with pytest --with pyyaml python -m pytest tests/test_reviewed_plan_extension.py -q -m container -k "test_spec_episode_node_suite or test_reviewed_plan_node_suite". Episode suite PASS, including the old-greeting-boundary negative control; reviewed-plan suite 68/69 PASS, with one unchanged baseline failure at tests/reviewed_plan_extension.test.mjs:754 (expected guidance description "Compaction focus text", actual "Bounded focus: compaction for ordinary handoff, current execution for execute-only"). A disposable offline Docker baseline copy with the original spec-episode.ts reproduces the same exact failure. Both failing assertion file and tool implementation match owned base b9f2fc48b8f678761ec175bcd9ded7e21bedb0f9 byte-for-byte. Evidence: .test-results/primeclaw76-reporting/regressions.log and baseline-guidance.log; tier-1 fixture manifest .test-results/20261212T170523Z-38766-72be3a2d/tier1/manifest.json records the broader run as failed. Initial bare python3 lacked pytest; uv's project test environment supplied pytest/PyYAML without kernel installation.
Read-only inherited-provider subagent review found no scoped code defect and one overly broad documentation claim; corrected it to apply only to exceptions reaching this finalizer. Existing adapter delete-then-nonzero conversion is deliberately unchanged in this slice.
Remaining approved work: explicit upstream-retention/separate-removal choice and exact-ref verification; early known-removability checks/reordering; nonforced Orca removal and branch dispositions; associated owner guidance and regressions. PAPI-64 confirmation repair and real foreign/unproved identities remain separate. This is a partial reporting slice, not the full task candidate or activation. Next boundary: owning Conversation reviews this exact commit and selects the next in-scope slice. Merge/release/global installation/restart/UAT/live historical cleanup require their separate authority; none performed.

Slice 2 begins from the owner-accepted reporting commit 4e57b7dd. Add explicit delete (default), retain-at-expected-head, and verify-absent upstream disposition through the existing tool/finalizer/adapter. Keep semantic terminal eligibility and gh/glab authorization in editable guidance. Include nonforced Orca worktree separation because retention must not rely on forced/provider branch retirement. Early-check/reordering work remains separate unless needed for this bounded slice. Use disposable Docker validation only; no live cleanup or activation.

Slice 2 validation checkpoint (code still unpublished): first Docker regression run found expected-schema/forced-removal test assumptions plus one malformed unbound fixture; those test-only expectations/fixtures were corrected. Rerun: Episode regression suite PASS (including existing negative-control boundary test); reviewed-plan suite 68/69 PASS, with only the previously reproduced baseline guidance-description mismatch (now line 755 after the schema assertion update). Logs: .test-results/primeclaw76-upstream/regressions.log and regressions-rerun.log; rerun fixture evidence .test-results/20261212T173125Z-54095-685c95e6/tier1/manifest.json. Read-only inherited-provider review found no concrete scoped code defect; no tests/probes/edits were delegated to it. Final scripts/test-tier1.sh --probe is running sequentially after regressions. Early known-removability/reordering remains unfinished; no full-task completion, global activation, or live cleanup claimed.
<!-- SECTION:NOTES:END -->
