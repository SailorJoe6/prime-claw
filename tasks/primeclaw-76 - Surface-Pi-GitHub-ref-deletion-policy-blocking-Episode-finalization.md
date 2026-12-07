---
id: PRIMECLAW-76
title: Surface Pi GitHub ref-deletion policy blocking Episode finalization
status: In Design
assignee: []
created_date: '2026-11-25 13:36'
updated_date: '2026-12-07 15:48'
labels: []
dependencies: []
references:
  - >-
    https://github.com/SailorJoe6/prime-claw/blob/d61702f642c75ce72aa2bb80ea166388d071ab89/tasks/primeclaw-75%20-%20Diagnose-task-Episode-cleanup-refusing-a-runtime-reported-idle.md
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
