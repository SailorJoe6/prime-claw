---
id: PRIMECLAW-87
title: Migrate prime-claw to Backlog.md v2.0.4
status: In Design
assignee:
  - '@Backlog.md-Expert'
created_date: '2026-12-21T17:08:00Z'
labels: []
dependencies: []
references:
  - PRIMECLAW-81
  - https://github.com/MrLesk/Backlog.md/releases/tag/v2.0.4
  - https://github.com/MrLesk/Backlog.md/compare/v1.55.3...v2.0.4
  - https://github.com/MrLesk/Backlog.md/blob/v2.0.4/MIGRATING-TO-2.0.md
documentation:
  - docs/backlog.md
  - docs/project-initialization.md
  - docs/evidence/primeclaw64-rollout-preparation.md
priority: p1
type: task
ordinal: 171000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Backlog.md v2.0.4 is the current verified stable release. GitHub and npm agree on lightweight tag/npm commit `d9a10d2b72b1885ae9bb92511be32411a13f920c`; the GitHub release `target_commitish` is an earlier feature commit and is not the tag identity. Prime-claw currently ships accepted v1.55.3 at `0cf4fdbc70020327f4366a29d3f405f83d180301`. The stable histories diverge by the replaced v1.55.3 release-preparation commit, so adoption must use exact source and migration evidence rather than a fast-forward assumption.

This is a major compatibility and data migration, not the pending v1.57.4 patch upgrade. Backlog 2 removes MCP in favor of `backlog agent-instructions`, changes stable JSON to schema 2, introduces multi-project workspaces and Flow/readiness, changes document update to edit, adds explicit clear flags and completion safeguards, changes project/category/label and finished-task storage semantics, and may automatically rewrite 1.x project data on the first project command. It can also refresh managed instruction sections. PRIMECLAW-81 and its exact Episode are paused before implementation and must remain intact until Joe gives that task an explicit terminal or supersession disposition.

Deliver a compatibility-reviewed, data-safe migration to exact v2.0.4. Rehearse every automatic rewrite on disposable byte-for-byte fixtures before any live project command can trigger it. Preserve independent task history, canonical IDs, task relationships, active and uncertain Episode authority, customized instruction assets, Beads-authoritative projects, unrelated state, and complete rollback inputs. Replace or adapt prime-claw's supported public integrations where MCP, schema-1 JSON, task paths, instructions, lifecycle, readiness, or workspace layout changed. Do not run a live migration, install globally, refresh managed assets, switch providers, abandon or clean PRIMECLAW-81, or move the Backlog.md Expert's stable pointer until the reviewed compatibility, migration, activation, restart, and UAT gates authorize those exact steps.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 GitHub release, lightweight tag, npm latest, npm gitHead, source ancestry, migration guide, build dependencies, and the exact v2.0.4 artifact are independently verified and recorded without treating release target_commitish as the tag or assuming a fast-forward.
- [ ] #2 Every automatic 1.x-to-2.x rewrite is identified from exact tagged source and rehearsed on disposable copies covering categories/labels, project workspaces, finished and archived task storage, documents, decisions, configuration, IDs, relationships, history, instruction sections, and interrupted or repeated migration behavior; live stores remain untouched during rehearsal.
- [ ] #3 Prime-claw no longer depends on removed Backlog MCP surfaces or schema-1 JSON assumptions: supported replacements use shipped CLI and `backlog agent-instructions`, schema-2 parsing tolerates documented additive fields, and task identity/path/history evidence remains exact across workspaces and lifecycle transitions.
- [ ] #4 Compatibility tests cover Flow/readiness semantics, configured final statuses, completion with unchecked criteria and `--force`, explicit clear flags, document edit behavior, task questions and decision promotion where publicly exposed, non-TTY behavior, environment loading, YAML metadata, timestamps, archive/completed/delete boundaries, and custom browser host behavior relevant to supported consumers.
- [ ] #5 Workspace and migration logic preserves one canonical task identity, independent `prime-claw/tasks` history, active and uncertain ownership bindings, exact provider revisions/evidence, task references and dependencies, legacy readable records, customized managed assets, and Beads-authoritative projects without silent rebinding, blanket repair, or cross-project mutation.
- [ ] #6 PRIMECLAW-81 and its active Episode receive an explicit operator-selected terminal or supersession disposition before v2.0.4 activation; until then their task, ownership, worktree, session, branch, terminal, and task-history resources remain unchanged and no stale v1.57.4 execute continuation is sent.
- [ ] #7 Necessary prime-claw code, workflow, tests, build pins, documentation, and instruction-template adaptations are reviewed and merged before migration or activation; candidate validation includes focused tests, Docker Tier 1, the supported exact toolchain, and published standalone CLI/instruction behavior.
- [ ] #8 Before any live write, each selected Backlog consumer has a verified backup/commit and a reviewed project-specific migration plan; unsafe doctor or first-command side effects, unresolved customization, active-owner identity drift, missing rollback evidence, or concurrent mutation stop that project without affecting others.
- [ ] #9 Exact v2.0.4 installation and approved project migrations run once in a bounded maintenance window, followed by one coordinated full Prime Agent restart and installed-boundary UAT across the owning Conversation, an applicable exact Episode, and an ordinary project session, including CLI, agent instructions, schema-2 JSON, workspace, migration, history, lifecycle, and rollback checks.
- [ ] #10 The Backlog.md Expert receives exact source, compatibility, rehearsal, backup, migration, build, install, restart, UAT, affected-project, unresolved-limit, and rollback evidence before deciding whether to advance `latest-stable`; failures remain explicit and never trigger automatic retry, cleanup, or destructive repair.
<!-- AC:END -->
