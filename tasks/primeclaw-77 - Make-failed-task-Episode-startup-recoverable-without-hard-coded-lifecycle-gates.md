---
id: PRIMECLAW-77
title: >-
  Make failed task Episode startup recoverable without hard-coded lifecycle
  gates
status: In Design
assignee: []
created_date: '2026-11-29 18:59'
labels: []
dependencies: []
references:
  - REQUIREMENTS.md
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
