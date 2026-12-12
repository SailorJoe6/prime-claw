---
id: PRIMECLAW-76
title: Recover Episode cleanup when upstream branch deletion is blocked
status: In Planning
assignee: []
created_date: '2026-11-25 13:36'
updated_date: '2026-12-12 16:36'
labels: []
dependencies: []
references:
  - >-
    https://github.com/SailorJoe6/prime-claw/blob/d61702f642c75ce72aa2bb80ea166388d071ab89/tasks/primeclaw-75%20-%20Diagnose-task-Episode-cleanup-refusing-a-runtime-reported-idle.md
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - src/prime-agent-plugin/extension-support/task-episode-cleanup.ts
  - src/prime-agent-plugin/extensions/reviewed-plan.ts
documentation:
  - docs/project-initialization.md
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
1. Extend the existing `finalize_task_episode` entry (`extensions/reviewed-plan.ts`) and finalizer (`extension-support/spec-episode.ts`) with an explicit merged-Episode recovery choice: keep the upstream ref at the expected head, or confirm it was removed separately. Allow explicit upstream retention on the first finalization call; do not require a preceding deletion failure. Leave the normal deletion request unchanged. In `task-episode-cleanup.ts`, reuse the configured fetch/push destination checks and exact `ls-remote` readback: require the expected head for retention, or a successful lookup with no matching ref for separate removal. Stop on drift, ambiguity, or lookup failure. Neither recovery choice runs a deletion push. Keep merged/published Done judgment and the branch choice in editable owner guidance. That guidance may direct the agent to use `gh` or `glab` after a rejected deletion push without asking again only when existing deletion authority and repository policy permit that route. Verify exact remote absence after success, then resume without another deletion push; do not build CLI fallback into the finalizer. Pass the choice to the existing finalizer; do not add a decision record or code to reconcile task state, classify terminal outcomes, or revise plans. Code verifies exact resource identity and runs the chosen native operations.

2. Use existing inspection and nested task-history checks before avoidable deletions. Check exact ownership, integration/head, worktree identity and known blockers (such as lock or dirt), runtime tree and session activity, attachments, and foreign terminals. Use the selected host’s supported ordinary nonforced removal without `--delete-branch`. Establish support from existing public host evidence or disposable validation; if support cannot be established, stop before avoidable loss. Do not add capability discovery or probe by removing live work. Recheck at mutation boundaries; these checks do not guarantee removal or rollback.

3. Resume from fresh observations of the same binding. Skip only resources proven absent; remove the remaining owned task clone/runtime as applicable, then the worktree using nonforced Orca removal without `--delete-branch`. Handle the exact local branch separately under the normal branch checks. Resolve and verify the upstream before losing local tracking configuration; reuse that exact identity for readback within the call, not a guessed ref or a new progress record. If a fresh attempt cannot re-establish required identity, report it as unknown. Verify the requested end state before clearing the unchanged owner entry.

4. Use the existing tool result to report the failing stage and original refusal with fresh observations of what was removed, what remains, and what is unknown. Keep ownership on incomplete cleanup. On success, report the local and upstream branch dispositions separately from retired resources. Update P17 and the editable owner guidance to explain the two recovery choices and when to stop. Do not add Pi/GitHub-specific matching, automatic fallback, forced cleanup, a recovery state machine, or a new progress store; leave the separate saved-session confirmation and identity defects alone.

5. Extend the existing cleanup and tool tests with disposable Git, Orca, and session fixtures. Start with a rejected upstream deletion, then prove each recovery choice resumes the same Episode without another deletion push. Cover failed ref readback and drift, early blockers before record loss, a later refusal with accurate partial results and ownership retained, and a safe continuation that skips proven-absent resources. Run relevant regressions and Docker tier 1 (`scripts/test-tier1.sh --probe`) during implementation. No live historical cleanup or activation as part of candidate validation.
<!-- SECTION:PLAN:END -->
