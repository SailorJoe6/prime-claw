---
id: PRIMECLAW-85
title: Accept canonical repository context for task Episode finalization
status: In Design
assignee: []
created_date: '2026-12-16T18:16:00Z'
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
