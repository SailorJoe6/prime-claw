# PRIMECLAW-78 — Episode public-policy provisioning

Candidate validation, 2026-12-01. This is not deployment or live UAT evidence.

## Change and production-path coverage

Task creation now fills missing project-customizable inventory destinations from
the effective source project before provider workspace preparation and initial
execute dispatch. Existing Episode files win; source templates and private state
are not copied. Both local and Orca creation use this shared step. Existing active
reuse does not refresh policy. See [project initialization](../project-initialization.md#public-policy-in-new-task-episodes).

Five Docker regressions in `tests/task_episode_admission_extension.test.mjs`
exercise `createTaskEpisode`, real disposable Git worktrees, native Backlog, and
fake session/Orca transports:

- local and Orca, each with ignored execute or tracked execute plus dirty primary;
- complete customized ignored handoff and discoverable policy before assignment;
- preserved tracked execute/code and excluded representative private/global files;
- absent optional workflows do not become prerequisites;
- complete canonical Episode-local handoff/execute loading after primary removal;
- unusable policy source fails before session/assignment, retaining worktree and
  truthful task status without inventing rollback.

Later handoff coverage loads its actual canonical policy; it is not a full
second handoff transport, model execution, or live owner/Episode UAT.

## Reproduction and results

All plugin execution was inside disposable Docker containers. No host plugin
probe, user-global installation, live Orca/OpenClaw mutation, merge, or restart.

Focused command inside the tier-1 image:

```sh
node --experimental-strip-types --test --test-name-pattern \
  'task Episode (provisions public policy|refuses an unusable policy source)' \
  /workspace/tests/task_episode_admission_extension.test.mjs
```

Result: **5 passed, 0 failed, 0 skipped**. The read-only public snapshot included
`src/prime-agent-plugin`, `tests`, `.agents/skills`, and `scripts`. It included no
live ownership, provider store, credentials, sessions, or host home. Docker used
`--network none --read-only --cap-drop ALL --security-opt no-new-privileges`,
`HOME=/tmp`, and a private `/tmp` tmpfs. The workspace was mounted read-only at
`/workspace`. Runtime image: `prime-claw-test-tier1:6ee5f4dfd193`.

Supported exact-source loader command (host Python orchestrates Docker only):

```sh
uv run --with pytest python -m pytest \
  tests/test_reviewed_plan_source_loader.py::test_reviewed_plan_loads_with_default_source_loader \
  -q -m container
```

Result: **1 passed**, `errors: []`; `reviewed-plan.ts` and `handoff-chain.ts`
registered their expected tools. The fixture verified the supported annotated
`cwd-fix-v0.9.8-r1` tag, tag object, peeled commit, tree and lockfile. Image:
`sha256:b95b8b7191796c1b54b89e9e7d4b5c64d11fa08a752cb3390c08176e3dfcc2f7`.
Runtime was offline with scratch state; exact container cleanup succeeded.

Broader Docker command in the same isolated snapshot/image:

```sh
node --experimental-strip-types --test \
  /workspace/tests/task_episode_admission_extension.test.mjs \
  /workspace/tests/beads_task_episode_admission_extension.test.mjs \
  /workspace/tests/task_providers.test.mjs
```

Result: **144 passed, 1 failed, 0 skipped**. The remaining failure is
`registered branch-local Backlog create observes live status after one immutable
assignment and recovers the same operation`: `Existing-operation continuation
requires the allocated independent Backlog Orca worktree`. Running that exact
test with the unchanged source and test blobs from base
`ee03e40308cada5616207692c6b30fbaca78dbb6` reproduced the same error (**1 failed**).
It is not introduced by this candidate and was not repaired here.

The broader snapshot additionally supplies the shipped public
`workflows/handoff.md` at `.prime-claw/workflows/handoff.md` because one older
regression reads that builder-local file as a fixture. The first broad run
without that fixture had **143 passed, 2 failed** (the same recovery failure
plus the missing fixture); no production policy/state was copied to fix it.
Raw local logs: `/tmp/primeclaw78-tier1-8x3f_gwk/{focused-tests,provider-suites2,baseline-recovery,source-loader}.log`.
Runtime image ID:
`sha256:ff3f1436381cfce42697fdf8a0b2013f43c50c4348893c1d157670c31b93f723`.

## Standard driver limitation

`scripts/test-tier1.sh --probe` was attempted with `TIER1_ENV_FILE` selecting a
disposable exact-tag checkout cloned inside Docker. Independent identity checks
matched `docs/prime-agent-installation.md`. The first run stopped in source
manifest capture because Docker's clone was root-owned; ownership of that
scratch checkout was corrected without changing its Git content. The next run
stopped before candidate load in builder initialization with `OSError`.

Run evidence: `.test-results/20261201T071407Z-3612026-824076d8/tier1/`.
`source-build.json` reports unchanged source inventories and clean exact builder
absence; `manifest.json` reports failed, no installed runtime. The builder drops
all capabilities but mounts a mode-0700 host-user-owned output directory. A
separate synthetic Docker reproduction with the same builder image, capability
flags and directory ownership returned `PermissionError errno 13` on directory
iteration. Shared test infrastructure was not changed in this bounded fix.
The standard apply/check/RPC probe therefore did **not** pass. The successful
source-loader check above is separate, not a claim that this driver ran.
