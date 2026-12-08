---
id: PRIMECLAW-79
title: Preserve the owning LLM provider at Episode launch
status: Done
assignee: []
created_date: '2026-12-05 16:13'
updated_date: '2026-12-08 16:27'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
modified_files:
  - .prime-claw/workflows/implement-task.md
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - src/prime-agent-plugin/extensions/reviewed-plan.ts
  - src/prime-agent-plugin/workflows/implement-task.md
  - tests/beads_task_episode_admission_extension.test.mjs
  - tests/spec_episode_extension.test.mjs
  - tests/task_episode_admission_extension.test.mjs
  - tests/test_reviewed_plan_extension.py
priority: p0
type: bug
ordinal: 163000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The OBT-4.19 owner reported that task-native Episode launch from an openai-codex Conversation created the Episode on openai and delivered the initial execute to that session. No provider switch was requested. The owner paused implementation. This crosses the required model/authentication route and can move work onto an unintended billing route. The cause and scope are not yet established.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A task-native Episode keeps the owning Conversation’s LLM provider unless an explicit operator choice authorizes a different provider.
- [x] #2 If the requested provider cannot be used, report the mismatch and do not deliver initial execute to a different provider.
- [x] #3 Verify provider inheritance and unavailable-provider behavior through the supported launch path.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Use the owning Conversation’s current LLM provider and model as the requested launch route. In the task-native launcher, cover fresh allocation and same-operation launch. Orca’s current project automation passes the execute prompt at launch, but `--provider prime-agent` names the agent, not the LLM route. Use a supported provider-aware Prime Agent launch surface that separates session startup from execute delivery. Keep the existing Episode identity and placement contract; do not change retained spec Episodes or upstream code.
2. Verify the effective provider of the exact bound session before delivering canonical execute once. If the supported launch cannot select or confirm the requested provider, or reports a different one, report the requested and observed route (or why it was unavailable) without delivering execute. Check the local daemon path as well: it already forwards the owner model, so change it only where the contract is not met.
3. Add focused Docker regression coverage for matching provider, unavailable or mismatched provider with zero execute deliveries, and preserved single delivery on the supported task-native path. Record source/runtime evidence without using OBT-4.19 or credentials. Run the prescribed Docker Tier 1 checks, publish the exact candidate and native task evidence, obtain independent review, and stop before merge or activation.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation candidate 539c8e0c903a293834da32944ce79c85bf629a8e on JLanders/primeclaw-79-provider-inheritance (base 08adc807), independent review and final Docker validation pending. Exact Orca 1.4.293 offline probe observed a prompt-free owned terminal and saved session with the requested fixture LLM provider, then one admitted native assignment; unavailable fixture provider did not start a session. No live OBT-4.19 or activation.

Final reviewed candidate: 42dc8de02ea91d4e132ccceb14924eba30a5ae41 on JLanders/primeclaw-79-provider-inheritance, based on published main 08adc8072983af6cf7486b92a0ddad9b41182d6a. Independent openai-codex/gpt-6.2-astra review found no outstanding material findings at this exact tip. The fix verifies the bound LLM provider before initial execute, refuses mismatch/unavailability without sending, and preserves exact terminal ownership and bind-only no-replay. Docker: final spec Episode suite passed; Beads admission and packaged Orca same-operation/lost-receipt recovery passed at 4c128400 (no production changes in final tip). Offline Orca 1.4.293 proof: one prompt on requested provider, unknown provider starts no session. Backlog admission: same 32 passed/1 failed on candidate and independent published-main baseline; branch-local existing-operation rejection predates this change. No live Episode or OBT-4.19 use. Awaiting separate merge approval; not merged, globally activated, or restarted.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged the independently reviewed provider-inheritance fix to origin/main at 42dc8de02ea91d4e132ccceb14924eba30a5ae41 after operator approval. Task-native launch checks the bound live LLM provider before initial execute and sends nothing if the provider is unavailable or does not match. Docker verified provider selection, single delivery, refusal, and bind-only recovery without replay. The Backlog admission suite had the same unrelated branch-local recovery failure on the candidate and published base (32 passed, one failed). No activation, restart, or resource removal performed.
<!-- SECTION:FINAL_SUMMARY:END -->
