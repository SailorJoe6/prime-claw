# PRIMECLAW-77: startup failure before session binding

The regression `task Episode startup times out after allocating a real worktree` uses a disposable Git repository, an independent Backlog store and real linked worktrees. It calls Prime Claw's task Episode creation operation. The Orca fixture returns an automation and run ID, but supplies no attached terminal or matching session. Prime Claw's actual binding loop times out. This models the boundary after allocation and before session creation, not Orca's real daemon takeover behavior.

The persisted owner slot retains the same task, operation, worktree ID and path, branch and base HEAD, along with the launch name and IDs and the timeout. There is no durable session ID, session file or live route to bind. Asking to bind a missing session does not launch again or send an assignment. The unrelated owner's record and worktree remain unchanged. The launch request and run ID do not prove assignment delivery.

Reproduce in the prepared Tier-1 test image from a linked worktree. Use `/tmp` as container CWD so Git does not try to resolve the host-only `.git` pointer in the mounted source:

```sh
docker run --rm --network none -v "$PWD:/workspace:ro" -w /tmp \
   prime-claw-test-tier1:6ee5f4dfd193 node --experimental-strip-types --test \
   --test-name-pattern='startup times out after allocating' \
   /workspace/tests/spec_episode_extension.test.mjs
```

The fixture then supplies positive knowledge that its failed run delivered nothing.
The owner selects the original operation without a `sessionId`. A new disabled
launch automation targets the same worktree; the adapter records one initial
execute assignment in a disposable JSONL session and exposes the matching visible
terminal. Prime Claw binds that session and removes only the new automation. The
fixture retains the failed automation and run in simulated native history; the
owner can record the timeout and IDs in existing task notes before launch. The test checks the
unchanged worktree ID, path, branch and HEAD, refuses a wrong operation and changed
worktree identity, and confirms that reobserving the active session does not send
another assignment or affect the unrelated owner.

A separate case starts with the same unbound failure. It verifies that cleanup
refuses a changed Orca worktree, an unbound saved session and an unowned terminal.
The fixture retires `failed-launch` after accounting for `failed-run`. A native
worktree removal error leaves the owner entry intact. After explicit clearance,
cleanup removes the old Git worktree, its nested Backlog clone and its branch,
and clears only the exact owner slot without requiring a session or assuming a
remote ref. The fixture then explicitly starts `fresh-fixture-operation` in a
different worktree and branch at the same base commit. It binds one durable
worktree-rooted fixture session with one initial assignment and leaves the foreign
owner, worktree, branch, and session unchanged. Neither cleanup nor reobservation
sends an assignment.

In real use, the owner must account for prior delivery and any conflicting live
launch using native evidence. Missing sessions or terminals alone are not enough.
If delivery is uncertain, stop. These fixtures do not validate live Orca or Prime
Agent startup.

## Exact continuation dispatch

The disposable recovery case also binds a real fixture session from an exact
record labeled `inactive`, then binds again with the `active` label. Both
requests use the same operation and durable session, without launch or prompt
replay. The active bind returns native messages; an explicit launch against the
same bound resources fails on the session/terminal conflict rather than
silently reusing the Episode. Ordinary active reuse still has separate coverage.
The label variation is fixture-only, not a live ownership recovery procedure.

## Container validation limits

The native cross-worktree REPL test failed on both baseline `44c164129b2ff20ce223ced778b523d883fdb127`
and the retirement candidate. Both runs used `SOURCE_LOADER_IMAGE=sha256:ccb680ca283850165e604b6913b4800bf6db5e814aeb458b48cf9168fb34cde0`
and `uvx --from pytest python -m pytest tests/test_reviewed_plan_source_loader.py -q -m container`
(the baseline selected only `-k native_observation_entry`). Both failed reading
`details.delivery.first` at `native_observation_entry.mts:431`; the candidate's
default loader check passed. This establishes that the failure predates the
retirement change, not its root cause. `scripts/test-tier1.sh --probe` did not
start: the worktree had no source-selector `.env`. Use a verified
`PRIME_AGENT_SOURCE` via the worktree `.env` or `TIER1_ENV_FILE` for the full probe.

## Cleanup-only retirement with unknown historical delivery

A `watchTimedOut` result may surface as unobserved `dispatch_failed` with a
terminal snapshot; it does not prove nondelivery. The cleanup-only fixture
models that history separately from the exact disabled launcher, non-pending
run, and current session and terminal observations. It removes the launcher
and calls the existing cleanup with the exact allocated HEAD and `abandoned`.
It does not run the fresh-start branch. The fixture checks that cleanup leaves
the unknown delivery and snapshot intact in simulated native history, removes
only the failed worktree and owner slot, and leaves the foreign resources and
published task unchanged. There is no new launch, dispatch, or allocation.
This is disposable Git/Backlog evidence with simulated Orca, not live Orca
validation or authority to retire anything outside the fixture.

## Owner review: rebind does not extend terminal ownership

The exact-session operation verifies the originally bound primary terminal and
preserves the existing owned handles. If no primary was established, it binds
only the verified Prime Agent terminal. The disposable recovery fixture rejects
a substitute primary, preserves the originally owned handles, and shows that
an unrelated shell remains outside ownership and blocks cleanup. The public
Orca launch reply distinguishes the observed run and session/terminal binding
from initial assignment admission. Explicit session rebind does not send a
prompt. The native recovery fixture now requests that action with `sessionId`
and checks native mutations and the durable user-message count.

## Native fixture teardown follow-up

The disposable source-mode run `20261130T150037Z-86318-df9da828` used real
Orca and the Prime Agent daemon. It recorded one initial assignment and one
saved user message. Explicit session rebind preserved the original bindings and
sent no message or task publication. Teardown closed the exact fixture launch
tab, waited for its wrapper to exit, returned zero, and verified the container
was absent. The fixture blob matches the tested bytes; production is unchanged.
The baseline-matched cross-worktree source-loader failure at
`native_observation_entry.mts:431` (`details.delivery.first`) is separate and
was not rerun. No live PAPI-29 validation.

## Owner review: relaunch preserves a pre-existing shell

Exact same-operation relaunch excludes handles already attached and unowned
before launch from the recorded owned set. The disposable Git/Backlog fixture
attaches an ordinary shell before relaunch and verifies the same operation
recovers with one assignment. Exact rebind keeps the recovered primary and
owned handles. Cleanup refuses the foreign shell and leaves it attached. This
is separate from the earlier native zero-send rebind proof.
