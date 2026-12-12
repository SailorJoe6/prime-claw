---
id: PRIMECLAW-83
title: >-
  Prime Claw: reduced work-tracking coverage and progress visibility after
  replacing Beads with Backlog.md
status: Done
assignee: []
created_date: '2026-12-11 20:07'
updated_date: '2026-12-12 17:28'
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
  - src/prime-agent-plugin/skills/project-templates/design.md
  - src/prime-agent-plugin/skills/project-templates/spec-it-out.md
  - tests/test_future_plan_skills.py
  - tests/test_conversation_oversight_native.py
  - tests/test_reviewed_plan_source_loader.py
documentation:
  - docs/backlog.md
modified_files:
  - tests/test_implementation_placement.py
  - src/prime-agent-plugin/skills/implement-task/SKILL.md
  - src/prime-agent-plugin/ROLE_KERNEL.md
  - src/prime-agent-plugin/skills/project-templates/prepare.md
  - src/prime-agent-plugin/skills/project-templates/execute.md
  - src/prime-agent-plugin/workflows/handoff.md
  - REQUIREMENTS.md
  - AGENTS.md
  - .agents/skills/backlog/SKILL.md
  - docs/backlog.md
  - tests/test_project_initialization.py
  - tests/test_future_plan_skills.py
  - src/prime-agent-plugin/skills/project-templates/design.md
  - src/prime-agent-plugin/skills/project-templates/spec-it-out.md
type: task
ordinal: 167000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## Operator-approved outcome and scope (2026-12-12)

Restore consistent native work tracking and useful progress visibility so agents maintain focus on the current goal and can continue across compactions and sessions. Joe completed a grill-me interview. The original planning-only request is historical: Joe subsequently directed PRIMECLAW-83 to completion under standing authority for needed non-dangerous, non-destructive actions in this owned Episode. Merge and global activation/restart remain separately controlled.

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
1. Put the approved policy in existing editable guidance.
   Update REQUIREMENTS.md with Joe's accepted tracking/continuity policy. Reuse an existing shared Markdown home and a short discoverable pointer from ROLE_KERNEL.md; add a separate managed skill only if existing guidance cannot serve ordinary sessions, Episodes and delegated workers clearly. State coverage, native search/reuse/create, meaningful checkpoints, follow-up authority, living plans and optional subtask/subagent decomposition once, then link rather than duplicate. Preserve selected-provider native commands, launching LLM provider, placement and owner-controlled lifecycle authority.

2. Reconcile only the guidance that drives the affected paths.
   Update shipped prepare/execute/handoff and direct implement-task guidance where it conflicts or lacks the shared policy. Reuse a native ticket before non-rudimentary work; keep its living plan/progress current and reread it at resume. Notes should state useful changes, tests/decisions/blockers and next action, not a transcript. Distinguish freely capturing follow-ups from starting only directly related blocking work. Encourage useful large-ticket subtask/subagent parallelism without per-step ticket overhead. Align this builder's AGENTS.md, Backlog skill and docs/backlog.md where necessary. Change asset inventory/apply/check wiring only if a new managed asset is actually needed; do not edit installed user-global copies as the implementation source.

   Keep coverage decisions, task reconciliation, iterative plan changes, next-step selection, scope and blocker judgments in LLM instructions. Do not add deterministic machinery to perform that reasoning, a parallel tracker, persistent tracking state, state machine, scheduler or approval engine. Use existing role-kernel/session context delivery. Only a demonstrated delivery failure that prevents a named acceptance criterion can justify narrow public-interface transport; record the failing case first. Such transport may load editable guidance, not classify requests, mutate tasks, trigger a turn or dispatch work. Do not patch Prime Agent or copy Beads hooks based on unproved causation.

3. Validate the approved behavior proportionately and document the result.
   Extend relevant existing instruction/template and lifecycle tests rather than build a new evaluation framework or exhaustive scenario matrix. Use a small set of representative disposable Docker scenarios to cover ordinary and Episode tracking, native meaningful checkpoints, compaction/fresh-session continuation, excluded questions/standalone exploration, follow-up capture versus execution, and useful decomposition with provider inheritance. Combine cases where practical. Verify that current native plan/progress lets the agent identify remaining work without repeating a completed slice; do not claim wording assertions alone prove model adherence. Run relevant existing initialization/continuation tests where affected, and after every plugin-source change run Docker tier 1 (`scripts/test-tier1.sh --probe` or the documented container suite). Report behavioral evidence and its limits.

   Update relevant docs/acceptance evidence, keeping REQUIREMENTS.md canonical. Keep this native task's living plan/progress current and publish coherent task edits promptly, separately from code. No known prerequisite task is required; reconcile current source changes when implementation starts rather than blocking on an unrelated Backlog upgrade. Deliver in the fewest useful reviewable vertical slices; decompose and use as many same-provider subagents as helpful when work is independently useful or parallelizable. Stop for candidate review. Planning/review does not authorize implementation, Episode allocation, global activation/restart/UAT or merge.

Current execution state (2026-12-12):
- Completed slice 1: shared Native work tracking policy and existing workflow pointers, requirements P6a and builder docs/tests; code 902658ba42d3c81deff2fe71065818dd81c1961e accepted. Final probe and focused checks passed with documented baseline failures. Do not repeat this implementation.
- Completed slice 2: accepted Astra discovery timing contradiction repaired in shipped design.md/spec-it-out.md. A meaningful planning-support checkpoint may create/reuse one In Design outcome ticket before product questions are resolved. Unfinished specification/open questions, exclusions and exact-task/provider/owner safeguards remain explicit. No new asset/state/hook/classifier/transport, baseline repair or activation.
- Slice 2 validation: focused static 12 passed; wider authoring/shared-policy 43 passed/3 failed/3 deselected, all three failures reproduced on unchanged b9f2fc48. Final-source Docker tier1 probe passed; extended native authoring sequence passed (one test); existing native compaction/reinjection suite passed (two tests). All successful fixtures record network isolation and verified teardown. Standalone source-loader continuity test failed building its fixture because GitHub certificate verification failed before candidate actions; no bypass or repair.
- Remaining acceptance evidence: actual model-chosen ordinary/Episode tracking/exclusions/follow-up boundaries/decomposition and task-semantic fresh-session continuation remain unproven. Scripted native CLI persistence and synthetic-provider native compaction are not model adherence. No existing authenticated model-backed disposable Docker candidate surface was found; the secure OpenShell route requires separate accepted deployment authority and is not available to this pre-merge slice. Do not create an evaluation framework, copy credentials or activate globally to conceal this gap.
- Next: Conversation reviews the published bounded repair and evidence, then chooses how to obtain the remaining real-model acceptance evidence within actual placement/credential authority. Remain In Progress for owner review; all AC remain unchecked. Code/task publication are separate; this Episode performs no merge/lifecycle promotion or extra assignment.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Planning checkpoint (2026-12-12): Joe completed the policy interview and requested planning only. Approved decisions are now preserved above; original researcher evidence remains historical. Reviewed current native task, source discovery/continuation guidance and independent task-store topology. Personal-brain fork-maintenance record supplies historical context only, not proof of present versions or causation. No code changed, implementation started, tests run, or Episode allocated. Next: operator reviews the plan.

Execution slice 1 (2026-12-12): exact owned Episode and independent published ticket verified. Implement shared native work-tracking policy in the existing global implement-task skill, with read-only discovery pointers from the role kernel and existing workflows. This avoids a new asset and remains reachable with customized prepare overrides. Reconcile builder guidance and requirements; add focused regressions and run Docker candidate validation. Remaining after this slice: representative model-behavior/continuity validation and any accepted findings. No global activation/restart or lifecycle changes. The accepted host backlog 1.55.3 is used (docs/backlog.md records activation); primary deps binary is an older 1.53.0 fallback and this linked worktree has no built submodule.

Guidance checkpoint: shared Native work tracking policy and existing workflow pointers implemented; requirements and builder docs aligned without a new asset or TypeScript change. New regressions were red before policy changes (2 failures) and now pass; focused placement/kernel/execute run: 16 passed, 1 container test skipped. Wider static run: 33 passed, 9 skipped, 4 failures; all four reproduce unchanged in git-archive baseline b9f2fc48 (stale handoff wording, initialize skill archive wording, builder template metadata, old migration assertion). No baseline repair is included. Docker probe and focused delivery/native-task regressions are running with the documented verified cwd-fix-v0.9.8-r1 source selector. Remaining: inspect Docker results, publish one code slice and acceptance evidence; model-adherence scenarios remain unproved.

Docker checkpoint: scripts/test-tier1.sh --probe passed (exit 0), using the verified documented source selector. Evidence: .test-results/20261212T165017Z-29530-6bbe7022/tier1; immutable image, offline plugin apply/check and RPC discovery passed, exact teardown verified. Focused Docker regressions and final read-only guidance check remain running; no source or global activation has occurred.

Final read-only guidance review found one in-scope contradiction: prepare claimed goals-and-heartbeats was its only required read while adding shared tracking guidance. Removed that obsolete claim and updated its existing regression assertion. Final focused static run: 17 passed, 1 container test skipped. Re-running tier-1 probe for the final source generation; focused Docker suites still running.

Slice 1 validation complete with qualifications: final tier-1 probe passed at .test-results/20261212T165310Z-31426-63e0527b/tier1 (setup.log + manifest.json record offline checks, RPC discovery and verified teardown). Focused Docker selection at .test-results/20261212T165120Z-30175-b8908490/tier1: 4 passed (test_apply_copies_the_complete_allowlist_and_check_accepts_it, test_final_role_reconciler_matrix[preserve], test_project_initialization_node_suite, test_handoff_chain_node_suite), 2 failed (test_template_review_node_suite: private-exclude assertion; test_supported_task_content_edits_leave_status_and_unrelated_work_unchanged: missing json import). Both reproduce on a disposable git-archive starting-tree fixture b9f2fc48: tmp/baseline/.test-results/20261212T165548Z-32757-e412b0af/tier1 and tmp/baseline-docker.log. Wider static run remains 33 passed/9 skipped/4 failures, all baseline-reproduced; focused final static 17 passed/1 skipped. Exact commands: TIER1_ENV_FILE=<documented verified-source selector> scripts/test-tier1.sh --probe; tmp/test-venv/bin/python -m pytest tests/test_implementation_placement.py tests/test_role_kernel.py tests/test_execute_skill.py tests/test_project_initialization.py::test_prepare_is_repository_generic_progressive_discovery -q; TIER1_ENV_FILE=<same selector> tmp/test-venv/bin/python -m pytest -q -m container tests/test_prime_agent_plugin_install.py::test_apply_copies_the_complete_allowlist_and_check_accepts_it "tests/test_prime_agent_role_protocol_install.py::test_final_role_reconciler_matrix[preserve]" tests/test_project_initialization.py::test_project_initialization_node_suite tests/test_project_initialization.py::test_template_review_node_suite tests/test_execute_skill.py::test_supported_task_content_edits_leave_status_and_unrelated_work_unchanged tests/test_handoff_chain_extension.py::test_handoff_chain_node_suite. Final review fixed prepare's obsolete only-required-read claim. docs/backlog.md records evidence and limits. No baseline test repairs, live provider calls, global apply/restart, status changes or AC completion claims. Next after owner review: representative behavioral scenarios and remaining acceptance evidence; do not reimplement this guidance slice.

Slice 1 published for Conversation review: code 902658ba42d3c81deff2fe71065818dd81c1961e on JLanders/prime-claw-primeclaw-83-episode-0c53a484, pushed non-force and verified by direct remote ref; git pull --rebase reports already up to date and code worktree/index are clean. Code commit contains only the 11 intended guidance/docs/test files; independent ticket history remains separate. Current plan/notes/docs describe remaining model-behavior validation and baseline test failures; task remains In Progress with no AC checked. No merge, lifecycle promotion, allocation, cleanup or live activation occurred. Review this guidance slice before choosing the next bounded validation slice.

Owner-accepted continuation checkpoint: Joe's standing completion authority supersedes historical planning-only wording. Accepted Astra discovery-ticket timing contradiction and its bounded repair are recorded in the current plan above. Handoff verified the exact referenced native observation, owner/session/worktree/provider binding, full committed previous/current ticket and diff, meaningful In Progress plan, and published clean code 902658ba42d3c81deff2fe71065818dd81c1961e. No implementation is performed in this handoff turn. Next execute continues the same task/Episode with the narrow discovery checkpoint repair and representative behavioral validation; no extra assignment/replay or global activation.

Slice 2 repair checkpoint: both shipped discovery skills now allow one native In Design outcome ticket at a meaningful planning-support discovery checkpoint before material product questions are resolved. They search/reuse the same outcome, preserve unfinished specification/open questions and exact task/provider/owner safeguards, exclude pure questions/standalone exploration, and do not authorize planning/implementation. New two-case static regression failed before the repair and now passes. Existing native authoring Docker sequence is extended for unfinished discovery plus scripted ordinary/Episode native plan/notes rereads in fresh CLI processes, with task-only history and unrelated index preservation. This is native persistence coverage, not model adherence or role enforcement.

Validation is running: Docker tier1 probe, extended native authoring sequence, and existing exact-source native cross-worktree compaction/continuation proof. Static authoring+placement selection is 43 passed/3 failed/3 deselected; the three failures reproduce on unchanged b9f2fc48 (two spec-it-out comma-wording assertions, one old builder-customization assertion), with no baseline repairs. Read-only inspection found no existing model-backed disposable candidate surface: Docker test networks are disabled and no host credentials are mounted. The secure OpenShell route requires separately authorized accepted deployment and is not an available pre-merge candidate path. Do not claim offline/scripted evidence proves tracking/exclusion/follow-up/decomposition decisions; actual candidate model adherence remains unproven. Next: inspect finished evidence, update docs/native plan, publish the bounded repair and report limits for owner review.

Validation checkpoint: final-source Docker tier1 probe passed (.test-results/20261212T171041Z-41623-e758d6a2/tier1), verified teardown. Focused static authoring/shared-policy selection passed 12 tests. Standalone exact-source native observation fixture failed before candidate actions because GitHub clone certificate verification failed; no TLS bypass or unrelated repair. Using the existing tier1 native-compaction suite as the bounded alternative; it and the extended native authoring sequence remain running. docs/backlog.md records the repair, exact evidence and model-adherence limits.

Slice 2 validation complete. Commands used with TIER1_ENV_FILE=/Users/jlanders/code/prime-claw/.test-results/prime-claw-4mw-source.env (verified cwd-fix-v0.9.8-r1 source): scripts/test-tier1.sh --probe => PASS at .test-results/20261212T171041Z-41623-e758d6a2/tier1; tmp/test-venv/bin/python -m pytest -q -m container tests/test_future_plan_skills.py::test_documented_task_authoring_cli_sequence_is_atomic_and_task_only => 1 passed, evidence .test-results/20261212T171133Z-42198-72a82537/tier1; tmp/test-venv/bin/python -m pytest -q -m container tests/test_conversation_oversight_native.py => 2 passed, evidence .test-results/20261212T171358Z-43852-1e990e3a/tier1. Each manifest reports passed, network absent, clean teardown and absent owned containers/builders.

Native authoring fixture now saves an unfinished discovery outcome/open question, revises the same task, records scripted ordinary/Episode content checkpoints, rereads living plan/notes from fresh CLI processes and preserves unrelated staged/working bytes with exact-task-only commits. Native compaction suite uses synthetic providers and retained-owner fixtures to prove actual compaction/reinjection mechanics; it is not task-native model adherence. Focused static command selected tests/test_implementation_placement.py plus discovery_checkpoint, binds_one_exact, supported_specification_fields and distinct_discovery_modes cases in test_future_plan_skills.py => 12 passed. Wider command: tmp/test-venv/bin/python -m pytest -q tests/test_implementation_placement.py tests/test_future_plan_skills.py -m "not container" => 43 passed/3 failed/3 deselected; the same three failures reproduced on tmp/baseline from exact b9f2fc48 with 2 passing parameter cases. Logs: tmp/primeclaw83-slice2-{static2,baseline-static,authoring,compaction,tier1}.log. The initial unmarked compaction invocation skipped both tests; only the explicit -m container rerun is claimed as proof.

Standalone command tmp/test-venv/bin/python -m pytest -q -m container tests/test_reviewed_plan_source_loader.py::test_native_observation_entry_durable_cross_worktree_repl --basetemp=tmp/primeclaw83-slice2-native failed before candidate actions: GitHub clone certificate verification in its separate source-loader Docker build. Full build evidence is tmp/primeclaw83-slice2-native/test_native_observation_entry_0/build.stderr. No TLS bypass, host credentials, unrelated repair or live deployment. docs/backlog.md records results and limits. Remaining model-backed acceptance gap is explicit in the current plan; do not repeat completed implementation or claim all AC fulfilled.

Slice 2 publication verified: code 28dc3542fda298f170430eb0b9404c7fac65a746 pushed non-force, direct remote ref matches, git pull --rebase reports up to date and code worktree/index are clean. Exactly four intended files committed; independent task content is separate. All validation handles finished, research child deleted and wait heartbeat removed. Stop after this bounded slice for Conversation review; no further implementation/activation or workflow replay.

Owner review (2026-12-12): accepted two-slice source candidate 28dc3542fda298f170430eb0b9404c7fac65a746 after independent openai-codex/gpt-6.2-astra review found no material defect. Discovery checkpoint finding is resolved. Existing native persistence/compaction and Docker delivery evidence is proportionate; limits on real-model adherence remain disclosed and are not a new live-evaluation or deployment requirement. Source is Ready for Merge under Joe standing safe-completion authority; not merged or activated by this status. Preserve the exact Episode/resources and source-versus-live distinction.

Owner terminal checkpoint (2026-12-12): merged reviewed PRIMECLAW-83 source into main by ordinary fast-forward and pushed non-force. Exact tuple: task PRIMECLAW-83; integrationBranch main; targetHead a70d6fe3aa00122932d5da1189cee053897acfec; candidateHead c9556ad47d6dac5082cf9d956e132f187490d8a7. Direct remote main and local/upstream equal candidateHead. Candidate adds only reviewed two-slice source plus reviewed allocation bookkeeping; no source change beyond independent Astra review. Unrelated templates.json bytes/index and PRIMECLAW-76 ownership fields preserved. Source task is Done with proportionate Docker/native evidence and disclosed model-adherence limits. No global plugin apply, activation or restart occurred.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Reviewable PRIMECLAW-83 slice 2 (not full task acceptance): published code 28dc3542fda298f170430eb0b9404c7fac65a746 on JLanders/prime-claw-primeclaw-83-episode-0c53a484. Discovery checkpoint contradiction repaired in shipped design/spec-it-out without repeating slice 1 or adding runtime machinery. Focused static 12 passed; wider static 43 passed/3 baseline-reproduced failures/3 deselected; Docker probe plus native authoring (1) and native compaction/reinjection (2) passed with verified teardown. Standalone source-loader test hit pre-action GitHub TLS build failure; recorded without bypass. Model-chosen ordinary/Episode behavior and task-semantic fresh-session continuity remain unproven; current offline fixtures cannot supply that model route, and no live activation is authorized. Remains In Progress with all AC unchecked for owning Conversation review. No merge, lifecycle promotion, global activation, allocation or extra assignment. Current living plan, docs and notes identify remaining acceptance evidence and do not repeat completed implementation.
<!-- SECTION:FINAL_SUMMARY:END -->
