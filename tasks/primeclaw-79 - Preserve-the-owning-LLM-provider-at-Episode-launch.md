---
id: PRIMECLAW-79
title: Preserve the owning LLM provider at Episode launch
status: In Design
assignee: []
created_date: '2026-12-05 16:13'
labels: []
dependencies: []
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
