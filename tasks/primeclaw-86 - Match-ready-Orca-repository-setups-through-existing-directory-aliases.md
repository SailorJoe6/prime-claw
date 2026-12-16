---
id: PRIMECLAW-86
title: Match ready Orca repository setups through existing directory aliases
status: Blocked
assignee: []
created_date: '2026-12-16T18:37:00Z'
updated_date: '2026-12-16T18:43:00Z'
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

Old-source red proof complete before plugin edit: same new disposable regressions on source8871f982 fail2/2. Registered owned Backlog handoff reproduces exact Reserved Orca project setup is no longer ready refusal; inventory alias equality fails0!=1. Evidence .test-results/primeclaw-86-f2a0a1a20702/old-source-red.log. Changed only readyLocalSetups to require statSync(...).isDirectory plus realpathSync equality, with unresolved paths excluded; no lexical fallback/global samePath or other selection checks changed. Real-directory inventory and registered continuation tests added; existing fictitious /repo success fixtures replaced with real directories. Full fixture suite is running; default pinned source-loader passed1/1.

New required fullTier1 attempt after source edit used canonical pytest tests/ -q -m container -x with isolated exact-supported dependency export and per-process selector, TIER1_KEEP_SHARE=1. This documented retention option is implemented in pytest fixture (not standalone driver), so pytest was selected to retain generated output. Failed at first fixture setup in3.81s before install/apply/check/probe or any test body: native source-builder initialization OSError/error/rc none, builder-failed, builder-container-wait BuilderError/exited/rc1. Evidence .test-results/20261216T184211Z-1445462-ee10b93e/tier1/{manifest.json,source-build.json}; 747deselected,1error (fail-fast). This is a required-gate FAIL, not fixture/loader equivalence or a CA blocker. Source checkout clean at a1faacd53ac4473a75de1d434afaf50945c2f647, full before/after inventory identical; exact builder e376d06fe9fc2a43433d17ce692c74d6f8cad3379984f061b933321e9da194ae clean/absent; runtime not allocated. Retained share/source-release now readable metadata1000:1000 mode0700, share755; exact failing errno/syscall still unproven. No harness/environment/permission repair or rerun. Output, source selector/input and evidence retained for separately scoped diagnosis. Next: finish existing fixture suite, commit exact candidate for parent independent review, retain failed validation gate/no push or Done. No live TASK503/Task12 invocation, activation or registry/resource change.
<!-- SECTION:NOTES:END -->
