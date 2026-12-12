---
id: PRIMECLAW-83
title: >-
  Prime Claw: reduced work-tracking coverage and progress visibility after
  replacing Beads with Backlog.md
status: In Planning
assignee: []
created_date: '2026-12-11 20:07'
updated_date: '2026-12-12 16:15'
labels: []
dependencies: []
references:
  - REQUIREMENTS.md
  - src/prime-agent-plugin/ROLE_KERNEL.md
  - src/prime-agent-plugin/skills/project-templates/prepare.md
  - src/prime-agent-plugin/skills/project-templates/execute.md
  - src/prime-agent-plugin/skills/implement-task/SKILL.md
  - src/prime-agent-plugin/workflows/handoff.md
  - .agents/skills/backlog/SKILL.md
  - docs/backlog.md
type: task
ordinal: 167000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## Operator-approved outcome and scope (2026-12-12)

Restore consistent native work tracking and useful progress visibility so agents maintain focus on the current goal and can continue across compactions and sessions. Joe completed a grill-me interview and requested planning only; implementation, placement, merge and activation are not authorized by this request.

- Track any work that benefits from even the smallest planning, might exceed a very short coding session, benefits from multiple small vertical slices, or is otherwise more than rudimentary. Exclude pure questions and standalone exploration; include exploration supporting planning. Search/reuse an appropriate existing ticket rather than create duplicates.
- Record meaningful checkpoints: completed slices, useful test results, changed plans, blockers, and before handoff. Keep the current plan, remaining work and useful continuation context durable; avoid repetitive activity/status logs.
- Freely capture discovered related or out-of-scope follow-up tickets and their context. Start such work without another approval only when it is directly related to AND directly blocks the current goal. Capture is not general implementation or scope-expansion authority. Existing safety, ownership and consequential-action boundaries remain.
- Keep one outcome ticket with a living plan and progress. Create subtasks when separate tracking is useful, not for every implementation step. Large tickets benefit from decomposition and subagent delegation, especially independent parallel subtasks; agents may use as many subagents as useful. Preserve the launching LLM provider and managed role boundaries.
- Apply the policy to ordinary direct work and managed Episodes. Work tracking does not impose Episode placement, mandatory formal planning for every small task, or new approval gates.

Use the project's sole selected native provider; this repository uses Backlog.md. Keep judgment in editable Markdown and native fields/history. No parallel tracker, automatic scope classifier, progress database, scheduler or upstream Prime Agent changes are needed by this outcome. The implementation plan is a revisable means, not additional product requirements.

## Historical investigation report

The following report was authored before the interview. Its problem-only and read-only statements describe that investigation, not the subsequently approved scope above. The original evidence and causality limits are retained.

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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Ordinary direct work and managed Episodes durably track work beyond rudimentary: any benefit from small planning, more than a very short coding session, or multiple useful vertical slices; pure questions and standalone exploration are excluded, planning-support exploration is included.
- [ ] #2 The native task is the living plan/progress record, updated at meaningful checkpoints (slices, useful tests, plan changes, blockers and before handoff), with enough current context for continuation across compaction and sessions without relying only on chat.
- [ ] #3 Agents may capture follow-up tickets/context without approval; starting one without another approval requires that it is directly related to AND directly blocks the current goal, while preserving genuine safety, scope, consequential-action and Episode-owner boundaries.
- [ ] #4 One outcome ticket may contain multiple slices; useful subtasks and large-ticket subagent decomposition/parallel execution are encouraged without per-step ticket overhead, a fixed subagent limit, or changing the launching LLM provider.
- [ ] #5 Shared editable guidance is discoverable during ordinary work and after context transitions; coverage and readiness remain LLM judgments, not coded classifiers or an added tracker, scheduler, approval engine or Prime Agent patch.
- [ ] #6 Relevant native-task, skill/template and Docker behavioral validation covers ordinary and Episode continuity plus excluded work and follow-up boundaries; docs and REQUIREMENTS.md agree, and validation limits are stated.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Establish the shared editable policy and its entry point.
   Update REQUIREMENTS.md with Joe's accepted tracking/continuity policy. Add one concise managed `prime-claw-work-tracking` skill (or reuse an equally clear existing shared Markdown home) for coverage, native search/reuse/create, meaningful notes, follow-up authority, living plans and useful subtask delegation. Add a short pointer in ROLE_KERNEL.md so ordinary sessions, Episodes and delegated workers discover it without duplicating the policy. Keep selected-provider commands native, provider inheritance unchanged, and no independent lifecycle/status authority for children.

2. Connect the policy to the actual project lifecycle.
   Reconcile shipped prepare/execute/handoff guidance and direct implement-task guidance with the shared policy: bind/reuse a native ticket before non-rudimentary work, maintain plan/progress during work, and reread the current task at resume. Checkpoint notes should carry what changed, useful validation/decisions/blockers and the next useful action, not a transcript. Distinguish follow-up capture from starting a directly related blocking prerequisite. Encourage subtask/subagent parallelism for large decomposable work without requiring a ticket per step or changing Episode ownership. Update this builder's AGENTS.md, Backlog skill and docs/backlog.md where needed so its own policy agrees. Update managed asset inventory/apply/check wiring only as required to ship a new skill; do not edit installed user-global copies or generated project assets as the implementation source.

3. Prove discovery and continuation, not just wording.
   Add focused instruction/template regressions around inclusion/exclusion, checkpoint cadence, follow-up capture versus execution, optional subtasks and same-provider delegation. Exercise representative ordinary and Episode paths in disposable Docker fixtures: a non-rudimentary multi-slice request uses/reuses a native task; a pure question or standalone exploration need not; a checkpoint is recorded before completion; after compaction and in a fresh session the agent can read the native plan/progress and identify remaining work without repeating the completed slice. Cover an out-of-scope follow-up recorded but not started and a directly related blocker, preserving normal safety/owner authority. Use the existing role-kernel/session context delivery first. If observed context delivery actually drops the shared pointer, add only the minimal supported public-interface transport to restore editable guidance, with no new turn, auto-dispatch, request classifier or task mutation in hooks. Do not copy Beads hook machinery based on unproven historical causation.

4. Validate, document and leave a reviewable candidate.
   Run the relevant existing skill/template, initialization and continuation tests; after every plugin-source change run Docker tier 1 (`scripts/test-tier1.sh --probe` or the documented container suite). Static phrase assertions are supporting evidence, not proof of model adherence; report behavioral test limits honestly. Update the relevant user-story/acceptance evidence and docs for the approved outcomes, keeping requirements canonical. Keep this native task's plan/notes and separately useful subtasks current as each slice lands, publish coherent task edits promptly and code separately. No known prerequisite task is required for this plan; reconcile current source changes at implementation time rather than blocking on the unrelated Backlog upgrade. Stop for candidate review; global apply/restart/UAT and merge remain separately authorized actions.

Suggested slices: (1) policy + discovery + focused tests, (2) lifecycle/native continuation integration + tests, (3) behavioral validation/docs and remaining in-scope corrections. Split or combine as useful; independent policy/test audits can run in parallel with as many same-provider subagents as helpful. No implementation was requested or started by this planning pass.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Planning checkpoint (2026-12-12): Joe completed the policy interview and requested planning only. Approved decisions are now preserved above; original researcher evidence remains historical. Reviewed current native task, source discovery/continuation guidance and independent task-store topology. Personal-brain fork-maintenance record supplies historical context only, not proof of present versions or causation. No code changed, implementation started, tests run, or Episode allocated. Next: operator reviews the plan.
<!-- SECTION:NOTES:END -->
