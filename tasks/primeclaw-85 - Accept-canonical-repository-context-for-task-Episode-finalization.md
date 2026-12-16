---
id: PRIMECLAW-85
title: Accept canonical repository context for task Episode finalization
status: In Progress
assignee: []
created_date: '2026-12-16T18:16:00Z'
updated_date: '2026-12-16T18:16:00Z'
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
- [ ] #1 Safe project-root symlink aliases and harmless repository subdirectories reach supported finalization successfully in disposable fixtures.
- [ ] #2 Only the lexical cwd equality gate is removed; existing wrong owner/task/branch/worktree/setup/busy/dirty/protected integration-ref refusals remain covered.
- [ ] #3 Run Docker-only candidate validation including Tier 1, and stop with a committed candidate for independent review before code push or Done.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Remove only the lexical finalization cwd equality guard. 2. Add supported-path disposable alias and subdirectory success cases and exercise existing identity/refusal coverage. 3. Run Docker Tier 1 and focused native checks; record true prerequisites and failures. 4. Commit exact-scope candidate and stop for parent-managed independent review; no candidate push, Done, live cleanup or activation.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Bound direct main checkout /home/sailorjoe6/Code/prime-claw at 8a19a276a6a81b834ae81ff0a24185321ae5de49. Canonical Git metadata lists only this primary checkout. Primary ownership has no PRIMECLAW-85 collision; three foreign records are preserved. Code and independent task clone were clean. Task clone safely fast-forwarded to current published history before search; stale duplicate PRIMECLAW-70 warning disappeared. Groma is unavailable and not needed for this narrow fix. Parent holds code publication and Done pending independent review.
<!-- SECTION:NOTES:END -->
