---
id: PRIMECLAW-80
title: Allow the owning Conversation to resume an interrupted Episode without replay
status: In Progress
assignee: []
created_date: '2026-12-05T17:26:00Z'
updated_date: '2026-12-07 15:09'
labels: []
dependencies: []
references:
  - PRIMECLAW-79
  - src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md
modified_files:
  - src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md
  - .agents/skills/blocked/SKILL.md
  - REQUIREMENTS.md
priority: p1
type: bug
ordinal: 164000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Joe identified the blanket “Never steer through chat” rule in `prime-claw-oversee-episode` as a workflow bug when it prevents the owning Conversation from asking its existing Episode to resume already-authorized, in-scope work.

Reported example: OBT-4.19 received its initial execute assignment, then stopped after read-only orientation and a scout launch. Joe corrected the LLM provider in place. The owner verified the same Episode idle on `openai-codex`, with no pending work or durable implementation edits. The workflow ruled out canonical continuation and barred a fresh direct resume instruction. Joe’s direct “continue” reached the Episode, which stopped at the still-Blocked ticket. This is distinct from PRIMECLAW-79 (provider selection at launch).

Keep the decision in editable workflow guidance. Distinguish a fresh, bounded instruction to resume the same work from replaying the initial assignment, retrying uncertain delivery, or creating another Episode. Preserve exact ownership, scope, real blockers and native lifecycle handling. This report does not authorize changing or dispatching the live OBT-4.19 Episode.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Editable guidance allows the owning Conversation to give its exact existing Episode a fresh in-scope resume instruction when already authorized and the actual stop condition is cleared, including when canonical continuation is not appropriate.
- [ ] #2 On a recorded native Blocked task, the owner checks the actual stop condition and follows native lifecycle guidance before resuming; a chat message does not bypass a blocker, grant new scope, replay the initial assignment, or retry an uncertain send.
- [ ] #3 Demonstrate the distinction with a disposable or documented walkthrough of the interrupted-after-delivery case; do not use the live OBT-4.19 Episode.
<!-- AC:END -->
