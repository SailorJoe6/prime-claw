---
id: PRIMECLAW-80
title: Allow the owning Conversation to resume an interrupted Episode without replay
status: In Progress
assignee: []
created_date: '2026-12-05T17:26:00Z'
updated_date: '2026-12-07 15:20'
labels: []
dependencies: []
references:
  - PRIMECLAW-79
  - src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md
modified_files:
  - src/prime-agent-plugin/skills/prime-claw-oversee-episode/SKILL.md
  - .agents/skills/blocked/SKILL.md
  - REQUIREMENTS.md
  - src/prime-agent-plugin/skills/project-templates/blocked.md
  - docs/conversation-driven-episode-oversight.md
  - tests/test_oversee_episode_skill.py
  - tests/test_blocked_skill.py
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
- [x] #1 Editable guidance allows the owning Conversation to give its exact existing Episode a fresh in-scope resume instruction when already authorized and the actual stop condition is cleared, including when canonical continuation is not appropriate.
- [x] #2 On a recorded native Blocked task, the owner checks the actual stop condition and follows native lifecycle guidance before resuming; a chat message does not bypass a blocker, grant new scope, replay the initial assignment, or retry an uncertain send.
- [x] #3 Demonstrate the distinction with a disposable or documented walkthrough of the interrupted-after-delivery case; do not use the live OBT-4.19 Episode.
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Direct guidance-only candidate: JLanders/primeclaw-80-resume-without-replay at d68fe76a521a7715cd10290a5eb507b6e5075d8b (remote tip verified). No runtime, approval, or receipt mechanism added.

Documented walkthrough (fictional Episode; no live dispatch):
1. The initial execute demonstrably reached the Episode. It stopped after orientation. Native observations identify the same durable session and worktree, account for prior effects, and show no conflicting work in the Episode or its descendants. The route is corrected in place. There was no canonical handoff chain to continue.
2. If the published ticket still records an actual blocker, the owner sends nothing. Once cleared, only the owner publishes truthful clearance and verifies In Progress and its availability to the Episode. If already In Progress, no status round trip is needed.
3. With the same scope already authorized, the owner can say: “Resume at the verified orientation checkpoint and take the next agreed implementation step.” This is not the original assignment or a raw execute workaround. If delivery is uncertain, effects are unaccounted for, work conflicts, or cancellation stands, this direct-resume path is not available.

Validation: git diff --check passed; Docker Tier 1 source-mode scripts/test-tier1.sh --probe passed (isolated plugin apply/check, offline RPC, teardown). Candidate worktree evidence: .test-results/20261207T151043Z-70164-7897361b/tier1/manifest.json and source-build.json. Verified upstream cwd-fix-v0.9.8-r1 at a1faacd53ac4473a75de1d434afaf50945c2f647. No live OBT-4.19 interaction; no merge, activation, or restart. In Progress pending integration review/approval.

Review revision (supersedes previous candidate SHA): 08adc8072983af6cf7486b92a0ddad9b41182d6a on JLanders/primeclaw-80-resume-without-replay, verified against origin. Shipped blocked template now matches the project blocked skill for both providers. Aligned the oversight documentation and updated obsolete focused assertions. No mechanism or requirement added in this revision.

Exact clean SHA verified in Tier 1 repository provenance. Docker Tier 1 source-mode scripts/test-tier1.sh --probe passed, including offline RPC and teardown. Evidence: .test-results/20261207T151650Z-95848-c6598b96/tier1/manifest.json and repository.json. Offline Docker python3 -m pytest -q -p no:cacheprovider tests/test_oversee_episode_skill.py tests/test_blocked_skill.py: 16 passed. Template parity and git diff --check passed. Integration/merge and activation remain on hold. No live Episode action.
<!-- SECTION:NOTES:END -->
