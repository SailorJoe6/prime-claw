---
id: PRIMECLAW-83
title: >-
  Prime Claw: reduced work-tracking coverage and progress visibility after
  replacing Beads with Backlog.md
status: In Design
assignee: []
created_date: '2026-12-11 20:07'
labels: []
dependencies: []
type: task
ordinal: 167000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Researcher-prepared issue report. The read-only investigation statement below describes the researcher’s work, before this ticket was logged. This ticket records the problem and evidence only; it contains no proposed fix or implementation decision.

# Prime Claw: reduced work-tracking coverage and progress visibility after replacing Beads with Backlog.md

## Problem

Prime Claw relies on Backlog.md as a replacement for Beads. Joe reports that, with Beads, a small AGENTS.md blurb led agents to track essentially every work item and continuously record progress. With Backlog.md, that pervasive tracking and progress visibility have not carried over.

The current shipped instructions support a material difference in tracking policy and instruction delivery. They do **not** support a conclusion that Backlog.md lacks progress-recording capabilities or instructions.

## Observed impact

The operator sees less consistent durable capture of work and its progress. This reduces visibility into what an agent is doing and what it has completed. It also weakens the continuity Joe previously experienced when relying on the tracker rather than conversation context alone.

The investigation did not measure missing records, audit individual Prime Claw Episodes, or reproduce the observation in controlled sessions. The impact above is operator-reported; the instruction differences below are verified source evidence.

## Evidence

### Different default coverage

Current Beads’ minimal AGENTS template says **“Use `bd` for ALL task tracking”**, forbids TodoWrite/TaskCreate/Markdown TODO lists, and directs agents to `bd prime`. Prime repeats that policy and says **“Create beads issue BEFORE writing code, mark in_progress when starting.”** This leaves little discretion to omit tracking for small code changes.

- [Beads minimal AGENTS template](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/internal/templates/agents/defaults/beads-section-minimal.md#L1-L18)
- [Beads prime core rules](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/cmd/bd/prime.go#L1048-L1076)

Backlog’s installed AGENTS nudge instead directs agents to `backlog instructions overview` and delegates the search/read/create/update decision to that guide. Its overview explicitly says:

> Create a task when work requires planning, decisions, or handoff notes. Search for an existing task first. Skip task creation for questions, exploration, and obvious mechanical edits.

Its execution and finalization guides also require user approval before expanding scope or creating/starting follow-up tasks.

- Local `src/guidelines/cli-agent-nudge.md:5–14`: [source](https://github.com/SailorJoe6/Backlog.md/blob/0cf4fdbc70020327f4366a29d3f405f83d180301/src/guidelines/cli-agent-nudge.md#L5-L14)
- Local `src/guidelines/cli-instructions/overview.md:3–7`: [source](https://github.com/SailorJoe6/Backlog.md/blob/0cf4fdbc70020327f4366a29d3f405f83d180301/src/guidelines/cli-instructions/overview.md#L3-L7)
- Local `src/guidelines/cli-instructions/task-execution.md:58–60`: [source](https://github.com/SailorJoe6/Backlog.md/blob/0cf4fdbc70020327f4366a29d3f405f83d180301/src/guidelines/cli-instructions/task-execution.md#L58-L60)
- Local `src/guidelines/cli-instructions/task-finalization.md:20–22`: [source](https://github.com/SailorJoe6/Backlog.md/blob/0cf4fdbc70020327f4366a29d3f405f83d180301/src/guidelines/cli-instructions/task-finalization.md#L20-L22)

Thus, replacing the tracker does not preserve Beads’ strongest default coverage policy automatically.

### Different reinforcement of instructions

Current Beads integrations repeatedly inject workflow context. Claude setup installs SessionStart injection of `bd prime --hook-json`; its documentation describes start/resume/clear and post-compaction delivery. Codex setup installs session/compaction hooks that inject prime and refresh it after compaction; its documentation says `bd init` runs that setup by default.

Backlog’s shipped CLI setup instead installs a conversation-start overview instruction and routes task work to phase-specific guides. The inspected shipped setup surfaces do not provide equivalent session/compaction reinjection. Its nudge says to reread the overview only if it has not already been read in the current conversation.

- [Beads Claude integration](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/docs/getting-started/ide-setup.md#L90-L104)
- [Beads Codex integration](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/docs/integrations/codex.md#L13-L31)
- Local `src/agent-instructions.ts:126–137`, installation mapping to CLI nudge: [source](https://github.com/SailorJoe6/Backlog.md/blob/0cf4fdbc70020327f4366a29d3f405f83d180301/src/agent-instructions.ts#L126-L137)

Repeated exposure is a plausible contributor to Joe’s experience, not an established causal finding about his historical setup or Prime Claw’s current runtime.

### Progress recording is already part of Backlog’s contract

Beads’ plugin skill says **“Add notes as you work (critical for compaction survival)”**. Its detailed workflow specifies logical stopping points, not every keystroke.

Backlog’s canonical execution guide likewise directs agents to work in short loops: implement a focused slice, run checks, and record useful progress with `--append-notes`. It also makes the task the plan of record. Therefore, absent progress notes on tracked Backlog work are not explained by an instruction to record only at completion.

- [Beads skill progress rule](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/plugins/beads/skills/beads/SKILL.md#L49-L56)
- [Beads note cadence](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/plugins/beads/skills/beads/resources/WORKFLOWS.md#L335-L351)
- Local `src/guidelines/cli-instructions/task-execution.md:29–45`: [source](https://github.com/SailorJoe6/Backlog.md/blob/0cf4fdbc70020327f4366a29d3f405f83d180301/src/guidelines/cli-instructions/task-execution.md#L29-L45)

## Caveats and conflicting guidance

- **Beads is internally inconsistent.** Its current plugin skill recommends TodoWrite for single-session linear tasks. Its boundaries guide warns against giving every tiny task an issue and reserves bd for work benefiting from persistence. This conflicts with the default AGENTS/prime rules. Joe’s observation matches the stronger default rules, but not every shipped Beads instruction. [Skill](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/plugins/beads/skills/beads/SKILL.md#L19-L28); [boundaries](https://github.com/gastownhall/beads/blob/fe6d3ca86ee1e9094861287a89946509d819f38d/plugins/beads/skills/beads/resources/BOUNDARIES.md#L353-L379).
- **Backlog has an optional-template inconsistency.** Its `project-manager-backlog` agent template labels implementation notes as “only added after finishing the code implementation,” contrary to its canonical progressive-note workflow. That template is not the default AGENTS nudge. Whether Prime Claw uses it was not established. Local `src/guidelines/project-manager-backlog.md:127–140`: [source](https://github.com/SailorJoe6/Backlog.md/blob/0cf4fdbc70020327f4366a29d3f405f83d180301/src/guidelines/project-manager-backlog.md#L127-L140).
- **Historical configuration is unknown.** Joe’s former Beads version, installed hooks, custom PRIME.md content, and actual instruction exposure were not established. Current integration behavior cannot be assumed to describe that historical installation.
- **Prime Claw-specific causation remains unverified.** This was an instruction comparison, not a Prime Claw implementation or configuration audit. It does not isolate provider behavior, Prime Claw lifecycle instructions, compaction behavior, or agent adherence as the cause.

## Version and investigation scope

- Beads: public `main` commit `fe6d3ca86ee1e9094861287a89946509d819f38d`, committed 2026-12-10. This is a current source snapshot, not a verified historical or released-version match for Joe’s installation.
- Backlog.md: local `latest-stable` checkout at `0cf4fdbc70020327f4366a29d3f405f83d180301`; installed `backlog --version` returned **1.55.3**. Installed overview, execution, and finalization output corroborated the cited source.
- Personal brain: searched Beads and Backlog.md and read `projects/backlog-md-fork-maintenance`. It supplied historical fork context, not evidence of the former Beads configuration; its older baseline was superseded by direct checkout/version verification for this report.
- Read-only investigation. No ticket was created, task state changed, repository files edited, or product decision made.

## Summary

The reported regression concerns Prime Claw’s experienced tracking coverage and progress visibility after the tracker replacement. Current Beads defaults combine broader mandatory tracking with repeated workflow-context delivery. Backlog explicitly narrows task creation while still requiring progressive notes for tracked work. These are meaningful differences, but the investigation does not establish which Prime Claw runtime behavior caused the observed loss.
<!-- SECTION:DESCRIPTION:END -->
