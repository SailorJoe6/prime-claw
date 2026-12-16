---
id: PRIMECLAW-86
title: Match ready Orca repository setups through existing directory aliases
status: In Progress
assignee: []
created_date: '2026-12-16T18:37:00Z'
updated_date: '2026-12-16T18:37:00Z'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
priority: p1
type: bug
ordinal: 170000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Fix the observed reserved Orca setup selection failure when a ready local repository setup uses an existing symlink alias of the canonical repository directory. The owning DGX Conversation reported one TASK503 handoff refusal before prompt publication: Reserved Orca project setup is no longer ready; no allocation was attempted. Reopen/route/owner and provider-clone preparation had real partial effects, which this source fix does not undo or replay. readyLocalSetups compares lexical paths and excludes the same directory before exact saved-ID selection.

Narrow scope: change only readyLocalSetups repository-path matching to canonical equivalence of existing real directories. Preserve raw setup row.path, stable IDs, local host, conflicting-project-ID and ready filters, explicit/reserved saved setup selection, routing and downstream repository/worktree/owner/resource checks. Missing, dangling, file and foreign directory paths must not match; no lexical fallback or global samePath change. Direct source fix only; separate from PRIMECLAW-85 finalization context veto and PRIMECLAW-84 placement redesign. No live task handoff/retry/cleanup, Orca/registry mutation, resource rebinding, installation, global activation or restart is authorized.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Canonical and symlink-alias inventory rows select the same ready local stable saved setup; missing, dangling, file and unrelated paths do not match.
- [ ] #2 Preserve ready/project/host/explicit saved-ID/remote/routing/no-fallback checks; fixture-owned continuation sends one handoff/execute pair to the same durable session/current route without allocation or initial assignment.
- [ ] #3 Add old-source red proof and Docker-only candidate tests; attempt required post-edit full Tier1 using supported isolated dependency setup and record actual results without treating prior failures or loader evidence as equivalence. Stop at committed candidate for independent review before code push or Done.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Replace only readyLocalSetups lexical repository-path predicate with canonical existing-directory equivalence. 2. Convert synthetic inventory tests to real temporary directories/aliases; add negative path/identity cases and owned registered continuation alias fixture; retain PRIMECLAW-85 coverage. 3. Prove old-source failure then candidate Docker fixture and pinned loader results; attempt new post-edit required Tier1 using supported exact dependency setup, retaining output only through existing documented options. 4. Commit exact-scope descendant and publish native evidence; stop for parent independent review, no candidate push/Done/activation/live invocation.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Bound direct primary /home/sailorjoe6/Code/prime-claw main at published 8871f9827b3d1c970d838950bf735c16a9cbd672. Source/index and independent task clone clean before task creation. Native tracker searched setup/alias/reserved/canonical and current inventory; no exact related task; 84 placement redesign and 85 finalization veto remain separate. Primary ownership has no PRIMECLAW-86 collision; foreign 59/76/81 records preserved. Groma unavailable and unnecessary. This authorizes source/tests only, no TASK503 retry or historical/live resource change. Review hold on code push/Done remains.
<!-- SECTION:NOTES:END -->
