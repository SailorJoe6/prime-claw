---
id: PRIMECLAW-76
title: Surface Pi GitHub ref-deletion policy blocking Episode finalization
status: In Planning
assignee: []
created_date: '2026-11-25 13:36'
updated_date: '2026-12-07 15:58'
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
## Context and intended outcome

The original PAPI-8 report exposed a real compatibility boundary: canonical Episode cleanup reached upstream deletion, and Pi's GitHub pre-push policy refused it. Later exact owner reports for PAPI-47/54/55/45/33/21 confirm partial cleanup: runtime/saved records and, where reported, the Episode task clone were removed before upstream refusal, while ownership, worktree, and refs remained. Preserve existing failure evidence; do not infer one owner's remaining resources from another's report. The policy intentionally rejects even one GitHub ref deletion after a prior mass-deletion incident. This ticket must preserve that policy, not weaken or bypass it.

Revise this existing maintenance tool narrowly so an owning Conversation can explicitly request retirement of an exact merged, published Done task Episode while retaining its exact local and upstream refs. This is a supported native finalization choice, not an ad hoc cleanup outside ownership. The ordinary result must distinguish retired runtime/worktree/ownership from deliberately retained refs and from incomplete cleanup.

## Required behavior and boundaries

- Add an explicit retain-exact-local-and-upstream-refs choice for the exact merged/published Done Episode. Do not attempt a remote deletion in this mode. Preserve the retained local branch and configured upstream ref at their verified exact heads. No dangerous cleanup choice becomes a silent default.
- Use ordinary NONFORCED Orca worktree removal, without delete-branch. Do not use --force, bypass hooks, use an escape environment variable, alter guard configuration, force client disconnection, or edit/adopt raw registries. Prime Claw plugin/container/scripts and supported public interfaces are the implementation surface; Prime Agent source and global installed support files are not.
- Before avoidable task-clone, runtime, or saved-record deletion, perform the actual available known-removability checks for the chosen operation. Preserve exact owner, operation, task, requested head, integration/main and publication facts, quiescent root and proven descendants, attachment and foreign-terminal identity checks, and all local/upstream ref-drift checks. Keep semantic terminal/publication judgment in the normal owner workflow. Orca has no dry-run: do not promise atomic preflight, race-free removal, or rollback.
- Keep actionable policy-blocked diagnosis for deletion paths. Report the exact refusal and stage, actual observed removed/remaining resources, retained ref names and heads, and incomplete or unavailable observations truthfully in the normal tool result. Do not claim full resource removal when refs are intentionally retained or later stages refuse.
- A later refusal preserves ownership and every remaining resource. Continue only the same exact owner/operation/task/head binding from freshly observed partial state when safe, recognizing already absent resources without recreating sessions or resources. Preserve normal ownership lifecycle and close the unchanged owner entry only after the requested retirement is verified. Add no cleanup progress store, receipt framework, generic backup/governance framework, or forced recovery.

## Separate defects and authority limits

PAPI-64 failed at exact saved-session deletion confirmation after two descendants were removed, five remained, and the task clone was gone. That confirmation defect is separate: do not silently repair it here or assume a daemon cause. Its evidence may inform a separate small proposal for disagreeing deletion evidence and remaining exact descendants. Retain-refs mode does not resolve independent real identity gaps; P39/P78 old-identity blockers and P58/P23 unproved-client/foreign-PTY cases remain protected.

Validate with disposable guarded-remote, Orca, and session fixtures only. Never re-run a live historical finalizer to reproduce. This authority covers design, normal planning, and conditional isolated implementation when semantically ready, stopping at a reviewable candidate. It grants no merge, release, global activation/install, restart, or live historical cleanup. Report the actual next safe activation boundary separately from source publication.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Using existing evidence and disposable fixtures only, preserve and explain the exact GitHub deletion-policy refusal, failing stage, source-versus-installed limits, and observed partial cleanup; provide an actionable blocked result without weakening or bypassing the guard or claiming completion.
- [ ] #2 For an exact merged, published Done Episode, an explicit native retain-exact-local-and-upstream-refs retirement removes only the authorized owned runtime/worktree and then closes normal ownership, uses ordinary NONFORCED Orca removal without delete-branch, sends no remote deletion, and verifies retained local/upstream ref names and exact heads in the normal result.
- [ ] #3 Available known-removability checks run before avoidable task-clone/runtime/saved-record loss. Disposable cases prove ref drift, foreign terminals, attachments, busy/current work, or changed exact identity refuse before that loss, while all existing owner/operation/task/head/integration/publication/quiescent-descendant guards remain effective. No atomic preflight or rollback is claimed.
- [ ] #4 A disposable late-refusal/partial-state case truthfully reports actual effects and remaining resources, retains ownership on incomplete retirement, and supports safe continuation of the same exact observed binding without recreating sessions/resources or introducing a progress-store/receipt framework. Missing evidence is not reported as absence.
- [ ] #5 Tests and editable owner guidance cover retain-ref success, deletion-policy blocked reporting, protected identity/liveness/ref-drift cases, and honest partial continuation. PAPI-64 saved-session-confirmation repair and real unproved-client/foreign-PTY identity gaps remain separate; no live historical cleanup, global installed edit, activation, restart, or release is performed.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Work from the isolated Episode's current source and exact published task. Recheck the existing cleanup seams in `extension-support/spec-episode.ts`, `extension-support/task-episode-cleanup.ts`, and `extensions/reviewed-plan.ts` under `src/prime-agent-plugin/`; reuse the existing task-history inspection/deletion helper. Preserve the original GitHub pre-push refusal and per-owner partial-effects evidence in the diagnosis. Source/installed byte equality is not loaded-generation proof. Do not reproduce on a live historical Episode.

2. Carry one explicit ref disposition through the existing finalizer parameters, orchestration, adapter, and result. Omission keeps deletion behavior; explicit retention skips upstream/local ref deletion and preserves both exact names/heads. Keep merged/published Done eligibility and explicit disposition selection in editable owner guidance and LLM judgment, not a new coded status/publication classifier. Do not extend retention implicitly to abandonment or unbound startup cleanup. Existing exact owner/provider/task/operation/requested head/integration/ref identity checks remain resource-operation checks.

3. Before deleting the nested task clone, runtime, or saved records, gather available factual removability evidence for the chosen operation: exact Git/Orca worktree identity, head and refs, Git worktree locks/registration, relevant ignored/untracked/dirt and nested-store state, native terminal ownership/attachments, root and explicit descendant idleness/actions/queues. Establish the actual selected Orca host's supported branch-preserving nonforced removal behavior through supported public host facts; newer client help alone is insufficient and no version threshold is assumed. If support cannot be established, return an actionable unsupported-host refusal before avoidable loss. Use ordinary Orca worktree removal without `--force` or `--delete-branch` for retention. Never probe by removing live work. Keep this a narrow adapter check, not a generic capability or preflight framework; Orca has no dry-run and checks are not an atomic-removal guarantee.

4. Retain the existing exact nested-task-store deletion and session-tree mechanics, with fresh checks at mutation boundaries. Preserve descendant parent-edge/duplicate/route checks, absent-root restrictions, foreign-terminal/unproved-client protections, configured upstream fetch/push destination checks, integration protection, and ref-drift checks. After nonforced removal, freshly prove runtime/worktree absence and requested exact local/upstream ref retention (or absence for deletion) before compare-removing unchanged ownership. A late native refusal leaves ownership and all remaining resources intact. Re-entry observes only the same exact owner/task/operation/head binding and safely recognizes proven-absent resources; never reconstruct a session or create cleanup state.

5. Make normal success/error output distinguish removed runtime/worktree/ownership, deliberately retained refs, and incomplete cleanup. On failure report the original native refusal and stage plus fresh observed remaining/removed resources and exact ref names/heads; observation failures stay unknown and must not mask the original error. Preserve actionable policy-blocked deletion diagnosis. Do not silently fall back to retention after a failed push. Keep PAPI-64's saved-session-confirmation defect and genuine historical identity gaps separate.

6. Extend existing cleanup/ownership and reviewed-plan tests with disposable guarded-remote, Orca, and session fixtures: retained-ref success with no deletion push; default policy-refused deletion and honest partial effects; unsupported retain host; early lock/dirt/ref-drift/foreign-terminal/attachment/busy/identity refusal before clone/runtime loss; late refusal and same-binding observed continuation; failed readback reported as unknown; unchanged owner retained until verified closure. Reuse existing tests rather than add a new harness. Update REQUIREMENTS P17 and existing owner guidance/docs with the bounded retain-ref exception, nonforce behavior, evidence limits, and source-versus-activation boundary. Run Docker tier 1 after plugin-source changes (`scripts/test-tier1.sh --probe`) and relevant existing regressions in the documented isolated environment. Commit/push the scoped candidate and native evidence promptly, obtain independent same-provider review, and stop at a reviewable candidate. No merge, global install/activation, restart, release, or live historical cleanup; those remain separately authorized later boundaries.
<!-- SECTION:PLAN:END -->
