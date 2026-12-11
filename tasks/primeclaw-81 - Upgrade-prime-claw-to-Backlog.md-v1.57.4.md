---
id: PRIMECLAW-81
title: Upgrade prime-claw to Backlog.md v1.57.4
status: In Design
assignee:
  - '@Backlog.md-Expert'
created_date: '2026-12-11T00:28:00Z'
labels: []
dependencies: []
references:
  - https://github.com/MrLesk/Backlog.md/releases/tag/v1.57.4
  - https://github.com/MrLesk/Backlog.md/compare/v1.55.3...v1.57.4
documentation:
  - docs/backlog.md
  - docs/project-initialization.md
  - docs/evidence/primeclaw64-rollout-preparation.md
priority: p1
type: task
ordinal: 165000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Backlog.md v1.57.4 is the current verified stable release. GitHub and npm agree on lightweight tag/npm commit `3f6349bae5c26abdf5ac528c3a9fdde723a9ab6c`; the GitHub release `target_commitish` is not the tag identity. Prime-claw currently ships and has accepted v1.55.3 at `0cf4fdbc70020327f4366a29d3f405f83d180301`. The release line diverges by a replaced release-preparation commit, so adoption must use the exact tag rather than assuming a fast-forward.

The upgrade intersects prime-claw's public Backlog integration in material ways. Task title edits now rename files while task-native ownership stores an exact `taskPath`; cross-branch identity and most-progressed selection changed; acceptance criteria reject line breaks; standalone binaries no longer auto-load `.env` or `bunfig.toml`; metadata is YAML-only with second-precision timestamps; browser hostname validation, cleanup concurrency, decision surfaces, build dependencies, and configuration serialization changed. The canonical `task view --json` task schema and MCP task tool names remain compatible in the source audit, but installed-boundary behavior has not been accepted.

Deliver a compatibility-reviewed, rollback-safe adoption of exact v1.57.4. Preserve ID-based authority and exact ownership evidence. A task rename must never silently rebind an active owner: either prove and carry the same native identity through a supported reviewed transition or fail closed with actionable recovery. Preserve customized managed assets, task history, active or uncertain Episode resources, provider boundaries, unrelated project state, and the existing v1.55.3 fallback until activation succeeds. Do not use this upgrade to adopt unrelated browser/decision features, switch providers, migrate Beads projects, rewrite legacy storage, run blanket repair, or move the Backlog.md Expert's stable pointer before verified activation and live UAT.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 GitHub release, lightweight tag, npm latest, npm gitHead, source ancestry, build toolchain, and the exact v1.57.4 artifact are independently verified and recorded; no comparison treats release target_commitish as the tag commit or assumes a fast-forward.
- [ ] #2 Published-binary compatibility tests cover the complete `task view --json` contract, additive JSON fields, MCP task tool discovery, single-line acceptance-criteria validation, YAML metadata, timestamp normalization, non-TTY behavior, archive/restore/delete boundaries, and custom final statuses.
- [ ] #3 Task identity tests cover non-title edits without path drift, title rename and collision behavior, old and new Git paths, same-ID cross-branch copies with matching/different/missing/date-only creation timestamps, active versus archived records, and most-progressed versus most-recent selection.
- [ ] #4 Prime-claw planning, admission, ownership, handoff, execution, publication, transition, and cleanup remain bound to one canonical task identity when Backlog changes a filename; active-owner path changes cannot silently rebind, mutate the wrong file, or strand an Episode without explicit recovery guidance.
- [ ] #5 The installed standalone binary is tested from relevant working directories with explicit process environment and proves it does not depend on implicit `.env` or `bunfig.toml` loading; required launch/build environment is documented and supplied by supported callers.
- [ ] #6 Known Backlog consumers and active or uncertain task-native owners are inventoried before activation; customized managed assets, independent task history, legacy archived records, Beads-authoritative projects, unrelated code changes, and live Episode resources are preserved without blanket doctor fixes or cross-project mutation.
- [ ] #7 Any necessary prime-claw compatibility changes and documentation are reviewed and merged before activation, and the exact v1.57.4 binary is built and smoked through the supported pinned toolchain with a verified v1.55.3 rollback artifact retained outside overwrite destinations.
- [ ] #8 One coordinated installation and full Prime Agent restart is followed by successful installed-boundary UAT in the owning Conversation, an applicable exact Episode, and an ordinary project session, including representative task authoring, path identity, history, lifecycle, CLI, and MCP behavior.
- [ ] #9 The Backlog.md Expert receives exact source, build, compatibility, install, restart, UAT, affected-project, unresolved-limit, and rollback evidence before deciding whether to advance `latest-stable`; failures remain explicit and do not trigger automatic retry or cleanup.
<!-- AC:END -->
