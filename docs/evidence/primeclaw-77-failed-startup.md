# PRIMECLAW-77: startup failure before session binding

The regression `task Episode startup times out after allocating a real worktree and recording a launch run` uses a disposable Git repository, an independent Backlog store and real linked worktrees. It calls Prime Claw's task Episode creation operation. The Orca fixture returns an automation and run ID, but supplies no attached terminal or matching session. Prime Claw's actual binding loop times out. This models the boundary after allocation and before session creation, not Orca's real daemon takeover behavior.

The persisted owner slot retains the same task, operation, worktree ID and path, branch and base HEAD, along with the launch name and IDs and the timeout. There is no durable session ID, session file or live route to bind. Asking to bind a missing session does not launch again or send an assignment. The unrelated owner's record and worktree remain unchanged. The launch request and run ID do not prove assignment delivery.

Reproduce in the prepared Tier-1 test image from a linked worktree. Use `/tmp` as container CWD so Git does not try to resolve the host-only `.git` pointer in the mounted source:

```sh
docker run --rm --network none -v "$PWD:/workspace:ro" -w /tmp \
   prime-claw-test-tier1:6ee5f4dfd193 node --experimental-strip-types --test \
   --test-name-pattern='startup times out after allocating' \
   /workspace/tests/spec_episode_extension.test.mjs
```

This is the failure baseline only. It neither changes recovery policy nor verifies a successful recovery or cleanup.
