---
id: PRIMECLAW-79
title: Preserve the owning LLM provider at Episode launch
status: In Progress
assignee: []
created_date: '2026-12-05 16:13'
updated_date: '2026-12-07 15:36'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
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
- [ ] #1 A task-native Episode keeps the owning Conversation’s LLM provider unless an explicit operator choice authorizes a different provider.
- [ ] #2 If the requested provider cannot be used, report the mismatch and do not deliver initial execute to a different provider.
- [ ] #3 Verify provider inheritance and unavailable-provider behavior through the supported launch path.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Use the owning Conversation’s current LLM provider and model as the requested launch route. In the task-native launcher, cover fresh allocation and same-operation launch. Orca’s current project automation passes the execute prompt at launch, but `--provider prime-agent` names the agent, not the LLM route. Use a supported provider-aware Prime Agent launch surface that separates session startup from execute delivery. Keep the existing Episode identity and placement contract; do not change retained spec Episodes or upstream code.
2. Verify the effective provider of the exact bound session before delivering canonical execute once. If the supported launch cannot select or confirm the requested provider, or reports a different one, report the requested and observed route (or why it was unavailable) without delivering execute. Check the local daemon path as well: it already forwards the owner model, so change it only where the contract is not met.
3. Add focused Docker regression coverage for matching provider, unavailable or mismatched provider with zero execute deliveries, and preserved single delivery on the supported task-native path. Record source/runtime evidence without using OBT-4.19 or credentials. Run the prescribed Docker Tier 1 checks, publish the exact candidate and native task evidence, obtain independent review, and stop before merge or activation.
<!-- SECTION:PLAN:END -->
