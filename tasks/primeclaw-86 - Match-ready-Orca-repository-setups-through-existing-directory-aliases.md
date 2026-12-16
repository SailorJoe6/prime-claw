---
id: PRIMECLAW-86
title: Match ready Orca repository setups through existing directory aliases
status: Blocked
assignee: []
created_date: '2026-12-16T18:37:00Z'
updated_date: '2026-12-16T18:52:00Z'
labels: []
dependencies: []
references:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
modified_files:
  - src/prime-agent-plugin/extension-support/spec-episode.ts
  - tests/spec_episode_extension.test.mjs
priority: p1
type: bug
ordinal: 170000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Fix the observed reserved Orca setup selection failure when a ready local repository setup uses an existing symlink alias of the canonical repository directory. The owning DGX Conversation reported one TASK503 handoff refusal before prompt publication: Reserved Orca project setup is no longer ready; no allocation was attempted. Reopen/route/owner and provider-clone preparation had real partial effects, which this source fix does not undo or replay. readyLocalSetups compares lexical paths and excludes the same directory before exact saved-ID selection.

Narrow scope: change only readyLocalSetups repository-path matching to canonical equivalence of existing real directories. Preserve raw setup row.path, stable IDs, local host, conflicting-project-ID and ready filters, explicit/reserved saved setup selection, routing and downstream repository/worktree/owner/resource checks. Missing, dangling, file and foreign directory paths must not match; no lexical fallback or global samePath change. Direct source fix only; separate from PRIMECLAW-85 finalization context veto and PRIMECLAW-84 placement redesign. No live task handoff/retry/cleanup, Orca/registry mutation, resource rebinding, installation, global activation or restart is authorized.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Canonical and symlink-alias inventory rows select the same ready local stable saved setup; missing, dangling, file and unrelated paths do not match.
- [x] #2 Preserve ready/project/host/explicit saved-ID/remote/routing/no-fallback checks; fixture-owned continuation sends one handoff/execute pair to the same durable session/current route without allocation or initial assignment.
- [ ] #3 Add old-source red proof and Docker-only candidate tests; attempt required post-edit full Tier1 using supported isolated dependency setup and record actual results without treating prior failures or loader evidence as equivalence. Stop at committed candidate for independent review before code push or Done.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Complete: narrow existing-directory alias match with preserved stableID/raw path and identity checks. 2. Complete: old-source red2/2; candidate Docker433/433, pinned loader1/1, static10pass/10skip; independent exact-candidate Astra/max review accepted. 3. Complete: unchanged reviewed candidate84b3a8a8 published/verified at origin/main after clean exact-base/remote/ownership checks. 4. Blocked: required fullTier1 initializationOSError remains failed; preserve retained source/input/output for separate bounded diagnosis or explicit test disposition. No Done, global refresh/restart/UAT or live retry is authorized by source publication.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Bound direct primary /home/sailorjoe6/Code/prime-claw main at published 8871f9827b3d1c970d838950bf735c16a9cbd672. Source/index and independent task clone clean before task creation. Native tracker searched setup/alias/reserved/canonical and current inventory; no exact related task; 84 placement redesign and 85 finalization veto remain separate. Primary ownership has no PRIMECLAW-86 collision; foreign 59/76/81 records preserved. Groma unavailable and unnecessary. This authorizes source/tests only, no TASK503 retry or historical/live resource change. Review hold on code push/Done remains.

Old-source red proof complete before plugin edit: same new disposable regressions on source8871f982 fail2/2. Registered owned Backlog handoff reproduces exact Reserved Orca project setup is no longer ready refusal; inventory alias equality fails0!=1. Evidence .test-results/primeclaw-86-f2a0a1a20702/old-source-red.log. Changed only readyLocalSetups to require statSync(...).isDirectory plus realpathSync equality, with unresolved paths excluded; no lexical fallback/global samePath or other selection checks changed. Real-directory inventory and registered continuation tests added; existing fictitious /repo success fixtures replaced with real directories. Full fixture suite is running; default pinned source-loader passed1/1.

New required fullTier1 attempt after source edit used canonical pytest tests/ -q -m container -x with isolated exact-supported dependency export and per-process selector, TIER1_KEEP_SHARE=1. This documented retention option is implemented in pytest fixture (not standalone driver), so pytest was selected to retain generated output. Failed at first fixture setup in3.81s before install/apply/check/probe or any test body: native source-builder initialization OSError/error/rc none, builder-failed, builder-container-wait BuilderError/exited/rc1. Evidence .test-results/20261216T184211Z-1445462-ee10b93e/tier1/{manifest.json,source-build.json}; 747deselected,1error (fail-fast). This is a required-gate FAIL, not fixture/loader equivalence or a CA blocker. Source checkout clean at a1faacd53ac4473a75de1d434afaf50945c2f647, full before/after inventory identical; exact builder e376d06fe9fc2a43433d17ce692c74d6f8cad3379984f061b933321e9da194ae clean/absent; runtime not allocated. Retained share/source-release now readable metadata1000:1000 mode0700, share755; exact failing errno/syscall still unproven. No harness/environment/permission repair or rerun. Output, source selector/input and evidence retained for separately scoped diagnosis. Next: finish existing fixture suite, commit exact candidate for parent independent review, retain failed validation gate/no push or Done. No live TASK503/Task12 invocation, activation or registry/resource change.

Candidate committed, NOT PUSHED: 84b3a8a8ecbf6601c36d87593bec66b2cf7b5a7e, exact descendant of8871f9827b3d1c970d838950bf735c16a9cbd672 on primary main. Only src/prime-agent-plugin/extension-support/spec-episode.ts and tests/spec_episode_extension.test.mjs changed. Global samePath/selectSetup/reservedTaskSetup/admission/routing/fallback and all downstream identity/resource checks unchanged;85alias/subdirectory coverage retained. Independent review is parent-owned and still pending.

Candidate validation completed: whole spec_episode_extension.test.mjs Docker suite433passed,0failed/0skipped (206top-level,129.07s); real-directory alias permutations choose the same saved stableID/raw path, foreign/missing/dangling/file/not-ready/conflicting-project cases refuse; registered owned Backlog alias-inventory continuation preserves exact durable/current route and resources, sends one canonical handoff/execute pair, no new allocation/initial assignment. Existing remote/explicit setup/no-fallback/worktree/ownership/refusal and85regressions all pass. Pinned documented default source-loader1passed in3.40s; static review module10passed/10intendedskipped. Evidence .test-results/primeclaw-86-f2a0a1a20702/{fixture-all.log,source-loader.log,static-review.log,old-source-red.log,tested-generation.json}.

Required fullTier1 is FAILED, not replaced by those passes. Exact attempt: TIER1_KEEP_SHARE=1 TIER1_ENV_FILE=/tmp/primeclaw-86-tier1-3g96po09/source.env uv run --with pytest --with pyyaml python -m pytest tests/ -q -m container -x --basetemp=.test-results/primeclaw-86-f2a0a1a20702/tier1-pytest. This uses docs/testing-strategy.md documented KEEP_SHARE supported by tests/conftest.py; standalone driver does not consume that flag. Native failure is initialization OSError category only, not proven errno/cause or CA. New86run .test-results/20261216T184211Z-1445462-ee10b93e/tier1 retains share/source-release and sanitized receipt; no new run or permission/source-builder/harness change after failure. Input /tmp/primeclaw-86-tier1-3g96po09/prime-agent and selector, isolated export image1441c39833feebfa392877fb1bc7222ec3a513b775ab85ffa24d9736403994ee, fixture snapshot /tmp/primeclaw-86-fixture-jglrf_li, and all output retained unchanged for bounded diagnosis per parent. Export container02116f577e44a249d5eeff5af6150221cd0898dc12c2090cc09f8884ed65d6bd was removed/independently absent before test. Builder e376d06f clean/absent, runtime never allocated, source inventory equal.

Candidate-source hashes match preserved executed fixture and loader snapshots. FullTier1 cleaned its automatic workspace despite retaining share; new independently reviewable tested-workspace snapshot reproduces exactly its manifest repository content/status digests and485entries (content6818b747e2062029d6d0a8e9df06980e678ef2e452893eddcafeceee94a29112). Candidate files match that retained generation. No source changes after validation. Code/index clean after commit, origin/main remains8871 pending review; selected native clone otherwise clean, stashes eb31d40308378f8a8ca413f351812242ed0a5a98 and caf3b2169a11d973ad9e3dc019bce0e92fc6f4be preserved; primary ownership bytes unchanged with foreign59/76/81 only. No live TASK503/Task12/dgx/Orca/session/registry action, installed/global activation/restart or service change. Status Blocked/AC3 unchecked; next parent review of exact candidate plus separate required-test disposition/diagnosis. Writer stops here.

Parent accepted independent gpt-6.2-astra max exact-candidate review: no material defect in84b3a8a8ecbf6601c36d87593bec66b2cf7b5a7e versus8871f9827b3d1c970d838950bf735c16a9cbd672. Reviewer verified public handoff, alias/negative identity cases, unchanged rawrowpath/stableID/downstream filters and evidence limits, plus native task checkpoint507625443f0d13877ae3e0876fa46c8191b27ddc/blob715c77e98078f681f9b95efec18bbf752d65dfbe. Parent lifted ONLY source-push review hold. No source revision or repeat tests.

Rechecked primary main/index clean, exact reviewed HEAD84b3a8a8ecbf6601c36d87593bec66b2cf7b5a7e with exact parent8871f9827b3d1c970d838950bf735c16a9cbd672 and only intended two paths; origin/main exactly8871, independent native clone clean/current50762544, foreign ownership raw bytes unchanged/no86collision, stashes preserved. Ordinary non-force exact-OID push succeeded; independent git ls-remote verified origin/main=84b3a8a8ecbf6601c36d87593bec66b2cf7b5a7e and primary main up to date. No force/reset/rebase/transport retry. Publication evidence added at .test-results/primeclaw-86-f2a0a1a20702/source-publication.log; existing evidence/input/output unchanged.

SOURCE PUBLICATION ONLY. PRIMECLAW-86 stays Blocked/NOTDone with AC3 open: required fullTier1 failed native source-builder initialization before install/probe; Docker433/433/loader/static passes and accepted review do not replace that gate. Exact errno/cause remains unproven; no run/permission/harness repair. Retained dependency/selector /tmp/primeclaw-86-tier1-3g96po09/{prime-agent,source.env}, fixture /tmp/primeclaw-86-fixture-jglrf_li, and new86share/output .test-results/20261216T184211Z-1445462-ee10b93e/tier1/share/source-release plus all evidence remain unchanged for separately scoped diagnosis. Next: separately bounded retained-output diagnosis and successful required gate or explicit operator disposition. Any later accepted-generation activation remains separate explicit authority: primary-main --user-global apply/check only after approval, coordinated quiescence/fullrestart, then affected owner/Episode/ordinary-session UAT; copy/reload/probe alone is not cutover proof. No globalinstall/check/activation/restart or live503/Task12handoff/cleanup/probes/Orca/session/registry/resource change performed. Writer stops after publication checkpoint.
<!-- SECTION:NOTES:END -->
