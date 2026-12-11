---
id: PRIMECLAW-82
title: Allow 15 seconds for Episode daemon greetings
status: In Design
assignee: []
created_date: '2026-12-11 18:45'
updated_date: '2026-12-11 18:46'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - src/prime-agent-plugin/extensions/reviewed-plan.ts
  - src/prime-agent-plugin/asset-inventory.json
  - >-
    PAPI-319 (external Prime Agent Pi coordination task: Allow 15 seconds for
    daemon greetings)
  - >-
    https://github.com/PrimeIntellect-ai/prime-agent/blob/v0.10.0/crates/pa-cli/src/daemon_client.rs#L19-L23
priority: p1
type: bug
ordinal: 166000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Joe authorized a reviewable Claw correction task after verifying that the plugin contains its own outbound daemon-protocol client for cross-session Episode operations. Claw remains an in-process Prime Agent plugin; this is not a separate daemon. Ordinary local plugin operations can use native ExtensionAPI calls and are outside this correction.

Correct the independently implemented DaemonJsonlClient greeting boundary so a valid daemon hello after 3 seconds but before a 15-second greeting deadline is accepted. Align this bounded behavior with the separately owned Prime Agent Pi task PAPI-319, whose current native specification is “Allow 15 seconds for daemon greetings” (In Progress, read 2026-12-11). PAPI-319 is external coordination context, not a local Backlog dependency and not authority to edit Pi.

Scope is the smallest Claw transport correction and focused regression evidence. Preserve distinct socket-connect and request budgets, wire behavior, existing delivery outcomes and no-duplicate mutation/replay rules. Cover the actual default PrimeSessionPublisher path used by Episode read preflight and delivery, rather than proving only an unused helper. Do not replace the whole client or redesign transport without demonstrated need. This task records the greeting-tolerance defect separately from the unresolved cause of the December 11 handshake incident; a longer valid-greeting window is not a demonstrated causal incident fix.

Verified source context at primary main 42dc8de02ea91d4e132ccceb14924eba30a5ae41: src/prime-agent-plugin/extension-support/spec-episode.ts defines DaemonJsonlClient at line 562; connect(timeoutMs = 3000) at line 585 supplies separate connect and hello timers; request at line 609 has its own later request timeout. PrimeSessionPublisher at lines 774–779 defaults to this client, not native Pi DaemonClient. For example, registered handoff_task_episode reaches the published-Backlog publisher/read-preflight path at lines 2304–2305 and 1582–1583, then cross-session delivery at 1622–1623.

File-level provenance: canonical source SHA256 624a48cd8ee5ba00582543c61d82a18f7d1285b9a3625cb9c1637555f964835c differs from installed ~/.prime/agent/extension-support/spec-episode.ts SHA256 898e8466f3309c3366276b93dbadfeac6b9ef20ebf81b823c0886397500a6e57. Installed bytes exactly match that source file at historical commit fa2bc6ddf697034e7573452162e6c2d085f572c2 (Git blob db13721c40370005d881c826ba0665b4037f5ee7). Both contain the 3-second default. This proves historical file content only, not full installed-generation provenance or the code loaded by a running process. Native Pi fixes do not automatically alter this Claw-owned implementation or its installed copy.

Joe subsequently authorized the delegated engineer to plan, implement, validate, independently review, merge to canonical main, and publish this exact task without redundant phase approval. The bounded change will use direct tracked implementation in the existing primary checkout; no Episode allocation is requested. Native Pi edits, live/shared-daemon probes or assignment replay, global apply/check, activation, restart, and release remain outside scope. Candidate plugin validation must use the repository’s prescribed isolated Docker workflow. Later runtime activation and loaded-generation UAT require their own authority. No matching existing Claw task or greeting owner was found in the synchronized editable task store and ownership registry at authoring time. Historical lookup limits are not a reason to reopen unrelated PRIMECLAW-18, 62, or 79.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Claw’s independently implemented Episode daemon transport accepts a complete valid hello after 3 seconds and before its 15-second greeting deadline through the default PrimeSessionPublisher path. Socket-connect and subsequent request budgets remain distinct and unchanged; ordinary in-process plugin calls are not rerouted.
- [ ] #2 Focused isolated regression tests demonstrate that the old 3-second greeting boundary fails the delayed-valid case and the correction passes it. Cover valid split hello frames, bounded missing or invalid hello, and early close, with no command write before a valid hello and no duplicate or replay of a synthetic mutation.
- [ ] #3 Required Docker Tier 1 validation passes for plugin-source changes. Record exact tested source and focused regression evidence, external alignment with PAPI-319, and the limits of installed-file versus running-generation provenance. Do not claim incident root cause, live recovery, installed activation, or loaded-generation success from candidate tests.
<!-- AC:END -->
