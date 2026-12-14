---
id: PRIMECLAW-81
title: Upgrade prime-claw to Backlog.md v1.57.4
status: In Planning
assignee:
  - '@Backlog.md-Expert'
created_date: '2026-12-11T00:28:00Z'
updated_date: '2026-12-14 17:10'
labels: []
dependencies: []
references:
  - 'https://github.com/MrLesk/Backlog.md/releases/tag/v1.57.4'
  - 'https://github.com/MrLesk/Backlog.md/compare/v1.55.3...v1.57.4'
  - scripts/build-backlog.sh
  - src/prime-agent-plugin/extension-support/task-history-workspace.ts
  - src/prime-agent-plugin/extension-support/task-episode-ownership.ts
  - tests/test_backlog_build.py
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. **Freeze the accepted baseline and verify the exact upstream input.** Record the code checkout, independent task-store head, active/uncertain task-native owners, known Backlog consumers, selected-provider markers, and current installed/candidate binaries without running blanket repair. Independently verify the GitHub release, lightweight `v1.57.4` tag, npm `latest` and `gitHead` all identify `3f6349bae5c26abdf5ac528c3a9fdde723a9ab6c`; record the release `target_commitish` separately, prove the non-fast-forward relationship to `v1.55.3`, and derive the supported Bun/build dependency set from the exact tagged source and lockfile.

2. **Add a published-binary compatibility gate before changing live authority.** Build disposable Backlog fixtures around the exact v1.57.4 standalone executable and cover the full versioned `task view --json` envelope (including additive fields), MCP task-tool discovery/names, single-line acceptance-criteria refusal, YAML-only metadata, second-precision timestamps, closed-stdin/non-TTY behavior, custom final statuses, and active/archive/restore/archived-delete semantics. Run the executable from the project root, independent task-store root, linked Episode-style roots, and unrelated working directories with an explicit process environment; prove no supported caller depends on implicit `.env` or `bunfig.toml` loading.

3. **Lock down native task identity and the rename boundary.** Extend fixtures for non-title edits, title renames and collisions, old/new Git paths, active versus archived copies, and same-ID cross-branch records with matching, conflicting, missing, and date-only creation timestamps, including most-progressed versus most-recent selection. Keep ID as canonical authority while retaining the recorded exact `taskPath`: an active owner whose same ID resolves at a different path must fail closed before planning/admission, publication, handoff, execution, transition, or cleanup mutation, with actionable guidance to restore the original path or perform a separately reviewed explicit ownership transition; never auto-rebind. Prove unowned native renames remain usable and unrelated owners, bytes, staging, and history stay unchanged.

4. **Adapt and pin Prime Claw only where the compatibility gate proves a need.** Update the submodule gitlink and every exact version/commit/toolchain binding in the host build script, runtime and Tier-1 Docker builds, build stamps/labels, CLI checks, fixtures, and maintained documentation. Make the smallest plugin/workflow changes needed for v1.57.4 JSON, path-rename, environment, timestamp, and lifecycle behavior; keep policy in editable Markdown and deterministic exact-resource checks in code. Do not adopt unrelated browser/decision features, migrate providers, rewrite legacy records, patch Prime Agent or upstream Backlog, or reset customized managed assets.

5. **Validate and publish a rollback-ready candidate.** Run focused source tests plus the complete Docker-only plugin candidate gate (`scripts/test-tier1.sh --probe` or the equivalent container suite), then build and smoke the exact macOS artifact with the verified pinned toolchain. Record source/tag/npm/ancestry, lockfile and toolchain, version, file type, mode, size, SHA-256, test results, affected files/projects, and unresolved limits. Preserve verified v1.55.3 copies for each overwrite destination outside the worktree, and review and merge all required compatibility code/documentation before any activation.

6. **Prepare one bounded activation window without mutating foreign state.** Re-inventory current Backlog projects, Beads-authoritative projects, customized assets, active/uncertain Episode ownership, independent task-history refs, and running/queued sessions. Coordinate quiescence with affected owners, retain every old-generation resource that a loaded process may read, and stop on identity drift, unsafe concurrent mutation, missing rollback evidence, or uncertain publication rather than repairing, force-stopping, retrying, or cleaning up.

7. **Activate once, prove the installed boundary, and hand off the evidence.** From reviewed canonical primary `main`, install the exact accepted executable (and refresh the user-global plugin only if accepted plugin source changed), verify command resolution/version/digest, then perform one coordinated full Prime Agent restart. Run representative authoring, JSON, MCP, rename/path-identity, history, lifecycle, non-TTY/environment, and rollback checks from the owning Conversation, one applicable exact Episode, and one ordinary project session while preserving provider boundaries. On failure, stop, retain receipts/resources, and coordinate restoration of the destination-specific v1.55.3 artifact under the same maintenance boundary. Send the Backlog.md Expert the exact source, build, compatibility, install, restart, UAT, affected-project, unresolved-limit, and rollback evidence; only that Expert may advance its separate `latest-stable` pointer.
<!-- SECTION:PLAN:END -->
