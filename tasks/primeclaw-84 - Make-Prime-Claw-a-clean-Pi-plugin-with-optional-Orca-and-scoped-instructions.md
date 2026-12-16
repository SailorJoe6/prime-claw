---
id: PRIMECLAW-84
title: Make Prime Claw a clean Pi plugin with optional Orca and scoped instructions
status: In Design
assignee: []
created_date: '2026-12-16 17:35'
updated_date: '2026-12-16 18:17'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/asset-inventory.json
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - src/prime-agent-plugin/extension-support/workflow-chain.ts
  - src/prime-agent-plugin/extension-support/project-initialization.ts
  - scripts/manage-prime-agent-delivery.py
  - >-
    /Users/jlanders/.prime/agent/session-artifacts/01a25877-7a02-73ed-a598-e7a6a0fa5b3a/cleanup-research-2026-12-13/track2-skill-placement-discovery.md
  - >-
    /Users/jlanders/.prime/agent/session-artifacts/01a25877-7a02-73ed-a598-e7a6a0fa5b3a/sub-16e4cbfd/clean-plugin-decision-brief-20261213-recovered.md
  - >-
    /Users/jlanders/.prime/agent/session-artifacts/01a25877-7a02-73ed-a598-e7a6a0fa5b3a/sub-16e4cbfd/orca-separation-report-20261212-recovered.md
  - >-
    /Users/jlanders/.prime/agent/session-artifacts/01a25877-7a02-73ed-a598-e7a6a0fa5b3a/sub-16e4cbfd/orca-reference-inventory-20261212-recovered.md
documentation:
  - REQUIREMENTS.md
  - docs/project-initialization.md
  - docs/prime-agent-installation.md
  - docs/conversation-driven-episode-oversight.md
type: task
ordinal: 168000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## Outcome and confirmed intent
Prime Claw must be a clean plugin for prime-agent-pi that works without Orca. The standard Prime Claw install includes its optional discoverable Orca skills by default. Users who choose to run Pi plus Claw inside Orca must still have useful optional Orca skills/integration; installing those skills does not require the Orca app or select/enable Orca use for a project, session or Episode. This is not a request to replace working session, ownership, worktree, launch, continuation or cleanup mechanics with Markdown.

Joe also requests targeted install/initialize responsibilities along two independent axes:

| Content scope | Agent-neutral instructions | Pi-specific instructions |
| --- | --- | --- |
| General across projects | Install under HOME `.agents/` | Install under HOME `.prime/agent/` |
| Project customization | Initialize under project `.agents/` | Initialize under project `.prime/agent/` |

The singular `.prime/agent/` spelling is confirmed. This is an audit and correction of actual placement, not a redesign of the existing distribution or customization model: install shared guidance and templates for per-project guidance in HOME, then copy editable per-project guidance into the project when Prime Claw is first initialized there. Preserve that template-copy model and its existing customization/update behavior. Classify semantic units, not just existing filenames: neutral policy must not retain hidden Pi tool/goal/session dependencies, and Pi-specific content must not appear neutral merely because it is Markdown.

## Required behavior and scope
- Make the core manual lifecycle usable on supported public Pi interfaces without Orca installation, registration, running services or an Orca project setup. Audit install, explicit initialize/upgrade, startup guidance, placement, fresh Episode creation, review, continuation and terminal handling. Orca being installed but unselected, unavailable or unregistered must not make the core path depend on it. Preserve native failure reporting for real core failures.
- Keep Orca integration optional and useful for deliberately selected Orca work. Preserve explicit host/setup targeting, operator visibility and same-resource lifecycle behavior there. An explicit Orca request that cannot be served must report that limit, not silently change placement. Separate integration guidance from core policy without assuming skills can perform missing runtime operations.
- Apply the matrix to shipped skills, role/context instructions, initialization guidance and internal lifecycle policy. Audit mixed assets before moving/splitting them, including tracking/orientation/specification prose, native tool adapters, goals/heartbeats, review and Orca-specific passages. Audit and correct the destinations of HOME shared guidance, HOME project templates and initialized editable project copies under the confirmed matrix. Do not replace initialized project copies with a new shared-default overlay model.
- Treat native discovery and internal workflow loading as different contracts. Current `.prime-claw/workflows/` files are explicitly loaded policy, not native skills or prompt templates. Preserve the distinction between discoverable skills and explicitly loaded internal workflows, with equivalent internal routing and no new discoverable workflow entry points. Correct paths and their readers only as needed for placement; do not redesign workflow exposure or falsely claim Pi discovers arbitrary instruction paths.
- Update all affected readers and delivery paths together: asset inventory, install/check tooling, initialize/reconcile and upgrade guidance, canonical workflow/execute loaders, role/startup/compaction readers, Episode policy provisioning, links, docs and focused tests. Preserve one coherent executable plugin generation and avoid stale or duplicate discoverable skill sources, not merely a successful copy.
- Preserve effective customized project and HOME content, unknown user instructions, valid accepted overrides and unrelated state during any future migration. Account for old/new destinations and stable asset identities; a path change alone must not strand a stale discoverable copy or replace a customized derivative with the upstream default. Keep read-only startup inspection and explicit reset/override authority. Preserve project-specific prepare/tracker/build guidance and the shared work-tracking coverage delivered by PRIMECLAW-83.
- Preserve active or retained Episode identities, policy snapshots and resources, including Orca-owned PRIMECLAW-59 and PRIMECLAW-76; the current ownership registry also includes PRIMECLAW-81. Done task status is not cleanup authority. Do not reallocate, migrate engines, remove owner/session/worktree/branch/terminal resources or make older loaded sessions consume newly substituted policy as an incidental layout change.
- Update REQUIREMENTS.md and current install/init/lifecycle documentation to express this intended change, including contradictory placement or Orca-selection assumptions. Older documents are not a veto of Joe's newer intent. Coordinate overlap with PRIMECLAW-10.37.4 (customization/hash simplification), 73/74 (startup update ordering/root config), and 72/75 (cleanup behavior); this ticket does not acquire their independent repair scope or rewrite them.

## Design latitude and boundaries
Research separation options and choose the smallest supported solution. The approved default installation of optional Orca skills does not decide whether inactive Orca runtime/compatibility code is bundled or separately packaged, nor does it choose per-project host-selection policy. Those implementation alternatives are not approved architecture. Preserve the existing HOME guidance/template installation, initialization copying, customization and update model: this work audits and fixes placement, not a new overlay/customization mechanism. Do not introduce a package manager, universal overlay engine, new framework or broad multi-agent runtime portability. Preserve current workflow exposure. Promised additional host support would require its own explicit product decision; neutral `.agents/` authoring alone does not establish universal discovery, common precedence, or Pi lifecycle support in Claude/Codex.

Identify the supported Pi artifact/build target and prove the public resident-session/loader route against it during candidate work; do not infer compatibility from an unrelated local checkout or installed version. Reflective constructor access or internal-prefixed environment variables are not established public contracts merely because the daemon wire protocol is public. An unsupported interface must be reported as a constraint, not worked around by patching Pi.

Scope is Prime Claw plugin/install/initialize/docs/tests through public Pi interfaces. No upstream Pi patch/fork, provider migration, unrelated tracker changes, general orchestration redesign, authentication work or credential access. This specification authorizes no implementation, planning admission, Episode allocation, live install/apply, restart, migration or cleanup. Eventual live activation remains a separate operator decision with the existing quiescence/full-restart/UAT and retained-resource boundaries.

## Evidence and limits
Specification source inspection used current code HEAD 8a19a276a6a81b834ae81ff0a24185321ae5de49, not research-era HEADs. The sole live Backlog store is the ignored independent `.backlog` clone on `prime-claw/tasks`; native task search/list found overlap but no existing task for this combined outcome. Current source still requests `registerOrca: true` during explicit reconcile; task Episode placement queries Orca inventory before selecting a local fallback; canonical execute/workflow readers use literal project paths. These are observed seams, not requirements to retain their implementation.

The durable placement/discovery research (2026-12-13, referenced below) contains the detailed asset classification and installed-Pi discovery evidence, but remains research/options, not operator approval. Its Orca cross-check supports the separation concern. The older personal-brain page `originals/one-hermes-many-openshell-trust-domains` reinforces preference for native composition and avoiding architecture astronaut work; it does not establish current packaging decisions. The original synthesis, Orca separation report and reference inventory were subsequently recovered verbatim by their synthesis author from retained Python strings into durable session artifacts and read in full. Their earlier HEADs, line references, installed-release observations and task statuses remain historical evidence, not current validation. The synthesis corrects the stronger original standalone claim: source allocation exists, but a complete standalone runtime lifecycle was not proven by that research. No runtime probe or live cutover evidence was collected in specification authoring.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Without Orca installed or configured, a representative core install → initialize → specify/plan → direct or isolated implementation → review/continue → authorized finish flow works through public Pi interfaces. Focused isolated tests cover the affected lifecycle mechanics; source checks alone are not reported as model-behavior proof.
- [ ] #2 The standard Prime Claw install makes optional discoverable Orca skills available by default without requiring the Orca app or selecting/enabling its use. Installed-but-unselected, unavailable and unregistered Orca cases do not obstruct or register/mutate Orca as a prerequisite of core use. Deliberately selected Orca placement remains supported, visible and exact; unavailable explicit placement reports the actual failure without silent fallback.
- [ ] #3 The shipped asset classification and resulting delivery place HOME shared guidance, HOME project templates and initialized editable project copies correctly in the HOME/project × neutral/Pi-specific matrix using `.agents/` and supported singular `.prime/agent/`. Preserve the existing install/template-copy/customization/update model; do not replace project copies with a new overlay model. Mixed content is split or honestly retained as Pi-specific.
- [ ] #4 Native discovery tests and explicit-loader tests separately prove the intended effective content. Preserve discoverable skills versus explicitly loaded internal workflows and equivalent lifecycle invocation, with no new discoverable workflow entry points. No duplicate executable plugin or stale/duplicate skill source is introduced by install, initialize or upgrade.
- [ ] #5 Upgrade fixtures preserve effective customized HOME/project content, unknown instructions, accepted overrides and project-specific prepare/tracker guidance. Old/new asset paths and readers remain consistent; unchanged defaults can update without silent reset or loss of customization.
- [ ] #6 Retained active/uncertain Episode fixtures preserve exact ownership, durable session, engine, worktree, branch and effective policy snapshots across the new layout. No live PRIMECLAW-59/76/81 resource migration or cleanup is implied; loaded-generation compatibility limits are documented.
- [ ] #7 Core Pi operations still provide real session/worktree/ownership/continuation/cleanup mechanics, and editable policy retains operator/Conversation/Expert authority, explicit placement and meaningful native tracking. Moving Orca prose into optional skills is not presented as proof of runtime decoupling.
- [ ] #8 REQUIREMENTS.md and current user/developer documentation explain the new scope, install versus initialize, optional Orca use and truthful discovery/loading behavior. Focused Docker-only candidate validation covers changed plugin surfaces; publication and isolated tests are distinguished from separately authorized live activation.
<!-- AC:END -->
