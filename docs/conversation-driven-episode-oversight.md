# Conversation-driven Episode oversight

## Episode creation and recovery: operator overview

PRIMECLAW-56 improves the existing Conversation → Episode workflow: **check
available prerequisites before allocating resources, then recover late failures
in the same resources when native evidence makes that safe.** It is a
reliability correction, not a new orchestrator, retry service, or user command.
The product intent remains [REQUIREMENTS.md, P12](../REQUIREMENTS.md#p12-create-one-isolated-episode-and-recover-in-the-same-resources).

### What changes for the operator

Previously, creation could allocate a branch/worktree and then fail while
preparing task history, before recording a session. Fresh admission could not
finish that partial operation, while normal handoff required an active Episode.
The original PRIMECLAW-45 incident used explicitly authorized deletion as a
workaround. Deletion and recreation are not the normal recovery design.

The owning Conversation now follows this sequence:

1. **Check before fresh admission.** Inspect the selected published task,
   committed execute/configuration assets, provider transport, and intended
   placement/runtime using native reads. A known unresolved prerequisite stops
   before fresh In Progress publication, reservation, or allocation. A file that
   exists only in the current working directory is not proof it will exist in
   the new worktree's commit.
2. **Inspect a partial operation before acting.** Preserve the original owner,
   operation, task/provider, code base, host, branch/worktree, and known
   session/launch identities. Read native task history, saved/live sessions,
   messages, queues, terminals, and launch evidence. A failed response or missing
   recorded session does not prove that nothing ran.
3. **Complete only a proven-missing step.** Reuse the same allocated resources
   and any established session/assignment. If delivery remains ambiguous, stop
   with the exact missing fact instead of resending or starting another Episode.

| Observed situation | Expected response |
|---|---|
| A discoverable prerequisite is unavailable before creation | Report the actual failure and task status; allocate nothing. |
| An allocated independent-Backlog/Orca worktree has no session or assignment, established by native inspection | Complete only missing preparation/launch in that worktree, with one initial assignment. |
| The exact session and initial assignment already exist | Bind/reuse them without another initial assignment. |
| Delivery, identity, or a supported continuation step cannot be established | Preserve resources and report the concrete evidence gap or interface limit; do not guess or delete/recreate. |

Only the owning Conversation may make the documented targeted correction to its
incomplete-creation ownership entry. It uses the existing lock, compares current
selected evidence before editing, preserves other owners, and verifies the
result. The operator need not hand-repair JSON; Episodes and Experts gain no
ownership-edit permission. Failed status publication is reported as actual local
versus published state, never assumed rollback.

### Scope, validation, and activation

This task reuses PRIMECLAW-55/58 mechanics. It adds editable workflow guidance,
aligned docs and tests, but no production TypeScript, recovery API, ownership
state/schema, checkpoint/receipt protocol, or automatic retry engine. The
representative integrated recovery exercise uses independent Backlog with Orca;
it is not universal recovery support for every provider, engine, or partial
failure. Foreign resources and genuinely ambiguous delivery still require a stop.

PRIMECLAW-56's implementation was accepted by the owner and independent review,
merged to main, published as Done with all seven criteria checked, and its
Episode resources/ownership were removed on 2026-11-12. The
[testing summary](testing-strategy.md#native-session-evidence-versus-orca-recovery)
separates demonstrated outcomes, historical attempts, and unavailable raw
artifacts. Scripted native tests are not proof of LLM-policy compliance or live
activation.

**Merged source is not global activation.** The merge/cleanup did not perform a
user-global plugin refresh or coordinated restart. Establish the active generation
through the separately authorized refresh/restart/UAT procedure; copy success or
`/reload` alone is not proof. Product/scope changes, merge, abandonment, activation,
and destructive recovery remain operator decisions.

For exact actions, use the existing editable
[pre-allocation checks](../.prime-claw/workflows/implement-task.md#check-prerequisites-before-fresh-allocation)
and [owner-led recovery procedure](../.prime-claw/workflows/implement-task.md#owner-led-creation-recovery).

## Task55 continuation and ticket-durability boundary

Ordinary task-native continuation now follows editable handoff/execute/oversight
policy rather than duplicated code status/design/branch/role-depth/dirt/upstream/
ancestry checks. Exact owner/task/worktree/branch/session/route addressing stays
mechanical. Current raw task/code and native session observations reach both
prompts and the caller. Task-native delivery uses ONE first `followUp` request
with `queueIfBusy: true`, so a heartbeat winning the observation/admission gap
can queue that request. First admission precedes the factual callback, then one
execute follow-up; these steps are not atomic or globally exactly-once.
Failure/uncertainty never causes automatic replay. Independent Backlog prepares
only the Episode task workspace, not the mutable primary. Beads old design and
successful native commands are not approval or exact-task publication proof.

The version-2-only refusal exception is governed by editable
`prime-claw-oversee-episode` guidance and [handoff failure disposition](handoff-chain.md#task-native-refusal-and-delivery-uncertainty).
Only reviewed evidence of definite first-stage refusal before admission followed
by a later explicit informed operator decision permits ONE canonical re-invocation
with the unchanged exact owner/provider/task/operation/durable session/worktree/
branch, original accepted scope/focus and current native facts. Refusal alone
is not authority or a new advance. Empty queues or missing observed actions alone
do not prove non-admission. Preserve preparation effects and evidence gaps;
source/runtime localization is not wire-level proof of every event. Uncertain
first admission, callback failure, and refused/uncertain second delivery remain
distinct stopped cases with no generic replay or chat steering. A demonstrably
completed handoff with failed or historically unproved execute, or a verified
pre-work runtime interruption of both received prompts, can instead reach the
separate informed-owner [execute-only continuation decision](handoff-chain.md#new-execute-only-continuation).
That is ONE NEW request on the same version-2 resources, not replay. This source
candidate supports the existing `handoff_task_episode` with `mode: "execute-only"`
and accepted execution focus in `guidance`; a loaded older generation still
cannot use it. Activation and actual historical recovery remain separately
authorized, not implied by source publication or candidate validation. It can
proceed to an informed decision without historical sender IDs/ACK/callback proof,
but never with known pending work or unproved current idleness.
Record findings and disposition through existing native task fields/history.
When available public evidence is insufficient, explain the exact limit and offer
missing-evidence inspection without sending work, pause, or separately authorized
normal terminal disposition—not a safe resend claim. Retained version-1 behavior
and routine successful future handoff authority are unchanged. This guidance
authorizes no historical recovery or live activation.

The complete46file durability correction uses the existing asset inventory,
not another policy registry. Coherent ticket updates are committed ASAP and
published promptly through native history. Backlog uses literal selected-file
commits in both topologies, excluding unrelated staging; code commits separately.
Beads v1.3.1 requires pending/staged touched-table/staged-set consequence review
BEFORE mutation/commit/push and actual task-history/publication inclusion checks,
not per-issue isolation or a replacement clean-working-set gate. Customized
project guidance is preserved. Candidate source is not global activation.

Older implementation detail below about creation clean-code/status checks and
exception-selected rollback is superseded by the accepted Task55 creation slice;
see [current task creation](backlog.md). Terminal/cleanup and recorded-operation
recovery still require their remaining Task55 work; retained version-1 behavior
is unchanged. This section is not whole-task acceptance or live cleanup authority.


Prime Claw uses the hierarchy **Universal → Project → Conversation → Episode**.
The Conversation supervises one implementation Episode. The Episode implements
an approved specification in its own worktree. Roles are responsibilities
expressed through normal skills and deterministic lifecycle state; prompt bytes
do not grant product authority.

## Authority boundary

The operator alone decides product direction, scope changes, merge,
abandonment, and any future remote transport. For task-native ownership, an
already authorized terminal outcome includes automatic prompt-led exact cleanup
after commit and push, without separate cleanup confirmation. Retained version-1
destructive cleanup still requires separate operator authority. The Conversation may review evidence, accept an in-scope candidate, record a bounded
revision, pause, or consult the operator. It does not implement Episode work.

The Conversation chooses how to meet the operator's request, not extra outcomes.
Plans, limits, checkpoints, implementation claims and review findings remain
revisable means; their presence in code, tests or task documents does not prove
necessity. Assignments distinguish requested behavior and genuine constraints
from the proposed approach. Independent review still catches concrete supported-
path, safety, security and interface defects, but a mismatch with an agent's
plan alone is not a product defect. A false claim may be corrected or narrowed
instead of building its machinery. Findings do not authorize repair scope:
the Conversation decides against the actual request, including removing an
unnecessary mechanism. Continuation and compaction retain that distinction;
“continue” adds no saved-copy, history-proof, loss, duplication, crash or replay
guarantees. Routine technique choices and correction of self-imposed constraints
need no new approval; genuine user limits and normal permission boundaries stand.

A retained version-1 Episode implements only its promoted frozen specification
and living execution plan. The active specification must match its exact
location and accepted digest in `.prime-claw/legacy-specifications.json`, while
the original future source may be absent. A version-2 Episode implements only the exact provider-native
task selected by its owner record. Provider-absent or `provider: "backlog"`
retains the canonical ID, project-relative task path, and supported Backlog
contract. `provider: "beads"` instead has no task path and binds the canonical
ID, published provider revision, complete raw task evidence, code base, and
Episode identity. Persisted ownership decides the mode and provider before
prompt tags; no universal normalized task replaces either native contract. A
live version-1 Episode additionally requires readable, non-empty active
specification and implementation-plan files in its recorded worktree. With no
ownership, equivalent files on canonical main remain valid old in-place legacy
work but do not create Episode identity.

## Planning and implementation admission

### Primary task-native path

The globally discoverable `plan` skill routes conversational planning to
`plan_task({"taskId":"TASK-ID"})` for one exact selected-provider `In Design` or
`In Planning` task. The compact-first chain binds provider/root, writes Backlog's
Implementation Plan or Beads' living raw `design`, and publishes native
`In Planning`. Planning alone stops for review and creates no Episode.
`design` and `spec-it-out` remain native project skills, also invocable through
`/skill:design` and `/skill:spec-it-out`.

Markdown interprets actual operator authority. An explicit conditional request
to plan then implement when ready may authorize that sequence within scope,
without fresh approval solely because planning finished. Planning or entry
invocation itself grants no implementation authority. Material ambiguity or new
scope requires clarification. Explicitly delegated task selection stays within
stated bounds and binds one exact canonical ID before native task operations.
Implementation eligibility requires existing `In Planning` after design and
planning, not dependency readiness alone or a separate phase-history proof.

For authorized implementation, `implement-task` invokes `implement_task(taskId,
host?)`. Before either workflow message, native code resolves the sole selected
provider and exact ready local Orca placement, or definitive-Orca-unavailable
local fallback only with no explicit setup request. Backlog retains its exact
ID/path and structured task; Beads retains exact canonical ID/root, native
`in_planning`, complete raw view and meaningful `design` without a task path.
Cancellation, ambiguity, provider drift, no ready setup, remote selection, and
malformed/negative inventory fail before messages or mutation.

The messages carry exact task/provider/root and optional stable host as facts,
not private approval. Preparation preserves the operator's actual instruction,
scope and conditional authority through compaction. The complete ordinary
`prime-claw-oversee-episode` guidance precedes semantic readiness. Before fresh
`create_task_episode(taskId, host?)`, the LLM uses supported native operations to
check selected-ticket history/publication, the chosen code base's execute and
task-store configuration, selected placement/runtime availability, and provider
remote/store configuration and transport that need no allocated worktree. A known
failure stops before creation with no new reservation or Episode resources and
reports actual native task status. These are editable workflow decisions, not a
new code preflight gate or approval protocol. Target-worktree clone materialization,
session creation and initial assignment remain after allocation.

Self-contained create supplies current native task, placement, ownership and
resource facts. It revalidates carried stable placement and never silently
substitutes it. A failed native status publication requires inspection of actual
task/history state, not an assumed rollback. There is no approval store,
consume/expiry guard, or required prior-entry sequence. For partial creation,
follow **Owner-led creation recovery** in the canonical project
`implement-task` workflow before active-session or Episode-report checks.
An unstarted Episode cannot supply a completion/blocker report. The exact owner
inspects current task/publication, resources, saved/live sessions and assignment
evidence, preserves every original binding, then may make only the documented
targeted ownership correction under the existing registry lock with a fresh
selected-entry compare-before-edit and verification reread. Other owners retain
their current raw entries; this is not an Episode/Expert edit permission.
Known session identity is never cleared to pass a guard, and active requires
both exact session and initial-assignment proof. Cleared incomplete creation can
use existing provisioning; unresolved evidence stays uncertain. Restore native
In Progress only when needed after accepted blocker clearance, publish it before
execution, and distinguish local from published state after failure. Complete
only proven-missing steps in the same resources through supported native
interfaces; the existing independent-Backlog/Orca operation/session seam is not
universal recovery support. Stop on foreign identity, conflicting sessions or
ambiguous delivery. No new API/state/receipt/retry engine or resource deletion is
part of this procedure; deletion is an exceptional operator-authorized workaround.

### Retained version-1 compatibility path

The global `plan-spec` and `implement-spec` skills use `plan_spec(location)` and
`implement_spec(location, host?)` for one exact operator-selected retained
`.ralph/plans/future/<slug>` folder. Ask if that location is missing or materially
ambiguous; never search for or invent it. Existing canonical `plan-prep` /
`plan-spec` and `implement-prep` / `implement-spec` IDs and customizable paths
remain unchanged. Optional explicit placement is structured operation data:

```text
implement_spec({"location":".ralph/plans/future/<slug>","host":"id:<setup-id>"})
```

The complete ordinary `prime-claw-oversee-episode` guidance precedes the retained
semantic-readiness phase. There is no guide activation, disclosure, hash, version,
receipt, readiness query, consumed state, or transcript redaction protocol.
Self-contained `create_spec_episode(location, host?)` checks current complete
bundle integrity and grandfathered frozen specification, capturing the current
bundle digest at concrete creation rather than requiring an invocation receipt.
Exact active version-1 ownership is checked before obsolete source lookup;
source-absent replay returns the same verified resources without another execute
assignment. Planning-only and conditional authority follow the same Markdown
boundary as task-native work.

Prime Claw registers no custom `/plan`, `/plan-spec`, `/implement-task`,
`/implement-spec`, or `/handoff` commands. Native built-ins and `/skill:` remain.
Successful admission queues work and ends the calling turn; it does not prove
compaction, readiness, or creation completed. Failed or uncertain admission is
not permission to retry or create duplicate resources. Ordinary `handoff` uses
`ralph_handoff`; owning Conversations use exact Episode lifecycle tools.

This interface change does not retire or migrate retained workflows or resources.
Keep supported old-layout handoff/execute fallback and every resource the loaded
generation may read. A later separately approved accepted-main refresh requires
quiescence, one coordinated full restart, and resumed owner/Episode plus
ordinary-session UAT. Copy success, `/reload`, or a fresh probe alone is not
cutover proof.

## One durable Conversation-keyed ownership registry

`.prime-claw/ownership.json` is the sole durable lifecycle registry. It is a
small human-readable object keyed by exact `ownerSessionId`; the former direct
record remains valid migration input and is converted on the next mutation:

```json
{
  "schemaVersion": 1,
  "owners": {
    "<ownerSessionId>": { "version": 2, "ownerSessionId": "<ownerSessionId>", "...": "..." }
  }
}
```

Each entry uses one of two strict, disjoint schemas:

- primary version 2 binds the owner Conversation and one provider-native task:
  Backlog retains canonical ID and project-relative path. Branch-local Backlog
  binds committed ticket evidence at the observed code commit; independent
  Backlog records `providerRevision` and `taskEvidence` for its separate task
  history, never at the code commit. Beads retains canonical ID with no path
  plus published provider revision and complete raw task evidence. All retain
  project root, exact code `baseRef`, and placement;
- retained version-1 compatibility binds the owner Conversation, approved
  future-folder location and slug, and a digest of the exact bundle bytes; and
- both bind the creation operation and engine, selected Orca setup and routing
  environment when applicable, exact worktree and branch identity, durable
  Episode session ID/file and refreshable route, terminal handles, and lifecycle
  status: `provisioning`, `active`, `uncertain`, or `inactive`.

Cardinality is one active Episode per Conversation, not one per repository.
Different Conversations can reserve and own independent Episodes concurrently.
Active task IDs/paths and retained source locations remain unique across all
entries. Owner-facing reads and updates select the exact `ownerSessionId`; only
binding-collision and worktree-activity checks inspect all entries. Registry
read-modify-write mutations use an inter-process lock plus atomic rename so a
concurrent reservation cannot overwrite another Conversation's entry.

Each strict entry persists lifecycle state plus durable owner, authority,
placement, and resource bindings. The registry is not an event journal and
stores no review, progress, merge, or abandonment receipts. Version 2 stores no
`cleanupHead` or cleanup-progress stage. The parser accepts and discards the old
optional head marker without migrating or rewriting foreign owners.

### Task-native integration target

Fresh version-2 admission records the current named branch as `integrationBranch`,
the code branch intended to receive the Episode. It is separate from `baseRef`
(the exact starting code commit), `branch` (the isolated Episode branch), and
provider revisions. Readiness shows the branch and exact code SHA. Explicit
values must be valid native Git branch names, not checkout shorthand.
`effectiveTaskEpisodeIntegrationBranch` returns the stored name, or `main` only
for older records that omit it. It never infers a target from the current
checkout. An active owner cannot change that effective target by replacing or
dropping the field. Provider-switch and evidence/route updates preserve it.
Version-1 records do not accept this task-only field.

Admission, recovery/replay, handoff, blocked handling, review, and terminal checks
use the same recorded integration target. The primary owner checkout must match
that branch; drift blocks without switching, rebinding, or fresh allocation.
Normal same-branch advancement remains valid under existing code ancestry and
publication checks. Cleanup deletes only the Episode branch and its exact
configured upstream (or verifies explicit merged retention), never the integration branch.

The [ownership foundation](evidence/primeclaw-48-integration-target-foundation-20261103.md)
was historical staging at `82a307079b9a5034303a8705337d3eb337791351`: it added the
binding while public admission was still main-only. The follow-on target-aware
lifecycle candidate and its validation belong in
[the second-slice evidence](evidence/primeclaw-48-target-aware-lifecycle-20261103.md).
Candidate validation is not live UAT or whole-task completion. Neither slice
rewrites live ownership or changes the separate primary-main user-global
activation rule.

An entry is written before its external mutation and updated at genuine external
boundaries. Active entries retain exact bindings needed for restart recovery.
Version-2 cleanup removes only the unchanged owner entry after all requested
resource dispositions are verified (including explicit merged upstream retention);
it leaves no inactive record. Version-1 final bookkeeping retains
its inactive record and idempotent replay behavior. The former per-slug identity
directory and transcript oversight markers are retired.

For grandfathered branch-local Backlog version-2 ownership, a short inter-process
admission lock serializes only the exact Backlog status edit, task-only commit,
and durable reservation.
The reservation seam targets the exact task/path/owner and requested code base,
then writes `provisioning` before resource allocation. Status/plan, task/code dirt
and code publication judgments belong to editable readiness policy, not this
resource operation. Its
allocator consumes only that reservation, creates the selected local or Orca
worktree from `baseRef`, skips bundle promotion, binds one durable exact-CWD
session, and sends one execute assignment carrying both the task ID and exact
owning Conversation registry key. The active execute policy treats that task as the sole durable
authority. The selected provider determines the native content/publication
contract: branch-local Backlog uses the code branch, independent Backlog uses
its nested task clone, and Beads uses raw native fields and Dolt publication.
The Episode preserves native `In Progress`; lifecycle transitions remain
Conversation-owned through the selected primary native history.

Retained version-1 compatibility ownership keeps its existing folder plan
workflow. Owned-resource recovery validates exact active resources before
reopening without reassigning. For version 2 this is an internal recovery seam:
public `implement_task` and `create_task_episode` admission reject existing
non-terminal ownership, and the owner continues through the existing Episode's
lifecycle surfaces. Partial provisioning or allocation failure becomes
`uncertain` and cannot replay fresh. The task creation operation reports current native facts, performs one requested
In Progress mutation and exact resource reservation/allocation, capturing the current named integration branch separately from its code base, and sends one
initial execute. Editable Markdown owns readiness, code basis and failure
disposition. It does not impose literal-main/whole-checkout-clean/upstream or
frozen-view approval, implicitly initialize during ordinary status publication,
or choose In Planning/Blocked from an exception. Backlog task-only commits and
Beads raw native qualifications retain their distinct history contracts.
Folder admission and close operations explicitly reject version 2;
task-native creation, handoff, lifecycle, and cleanup use their separate public
surfaces.

## Guarded version-1 to version-2 ownership bridge

A live retained Episode can become task-native without creating a second
Episode only through `transition_spec_episode_to_task`. This exceptional
cutover is not admission or ordinary handoff. It is available only after its
bridge candidate has been separately reviewed, merged to canonical primary
`main`, applied user-globally from that checkout, followed by a full Prime Agent
restart, and proven by UAT. The exact owner supplies the retained source,
canonical task ID, reviewed pushed Episode head, activated pushed main head, and
explicit readiness confirmation.

Before review and cutover, the owner explicitly authors the selected
provider-native task with its native CLI, preserves the retained specification
and living plan in provider fields, records the exact superseded-source marker
in Backlog references or a Beads notes line, publishes it, and prepares the
same provider workspace in the retained Episode. The tool never creates that
task or workspace.

Before the one atomic ownership write, the host proves:

- the caller is the top-level owner Conversation in pushed primary `main`, where
  `HEAD` equals both upstream and reviewed evidence, no merge, rebase,
  cherry-pick, or revert is in progress, and no staged or tracked changes exist;
  unrelated untracked paths are allowed;
- active version-1 ownership matches the exact source, operation, Episode,
  worktree identity/path, branch, and optional Orca resources; the recorded
  runtime route must either remain exact or be absent while one sole idle
  durable session exposes a verified current replacement route;
- the exact selected-provider task remains `In Progress`, its Backlog
  Implementation Plan or Beads design exactly retains the living execution
  plan, and it retains the exact superseded-source marker;
- branch-local Backlog keeps the existing committed main/Episode blob and exact
  plan checks; independent Backlog instead proves the exact directly published
  `refs/heads/prime-claw/tasks` revision in both existing nested clones, using
  committed ticket references and native transition facts. Exact comparison of
  a saved raw envelope is limited to historical transition replay. Beads proves
  one clean stable published Dolt
  revision/ref and equal complete raw task views in both workspaces;
- the readable active specification and plan remain tracked at the reviewed
  Episode head; the original legacy `baseRef`, historical recorded head,
  reviewed Episode head, and activated main head have safe code ancestry,
  without pretending provider history belongs to the code DAG or requiring a
  pure legacy admission to be a Backlog task-only commit; when Beads is selected,
  the preserved historical head must also be an ancestor of the reviewed
  Episode head so its first handoff and cleanup remain usable; and
- the durable Episode session is unique, exact-CWD, and fully idle, with exact
  connected writable visible Orca terminal inventory when applicable.

The atomic replacement removes only `version`, `sourceLocation`, `slug`, and
`bundleDigest`; adds version 2 plus the provider-native task binding and, for
independent Backlog or Beads, its current published revision and complete task
evidence; updates bookkeeping time; and preserves every common owner,
operation, original `baseRef`, Episode, durable session ID/file, worktree,
branch, recorded-head, and Orca field. When a full restart replaced only the
ephemeral runtime route, the same atomic write binds that sole verified current
route; it refuses the refresh if the recorded route is still live, another
durable match exists, or any owner, CWD, branch, worktree, session-file, or
resource evidence differs. The tool creates no resource, assignment, task,
workspace, provider commit, code commit, merge, handoff, finalization, deletion,
or cleanup. The host pairs the final provider proof, then immediately re-proves
the exact code heads and clean worktrees before either the sole write or a replay
return. Only an exact same-binding replay is idempotent. Dirty, partial,
foreign, divergent, unpublished, busy, missing, or unverifiable state fails
closed with version-1 authority and blocked recovery unchanged. The active pair
remains until the later, separately reviewed repository-local deletion.

## Retained version-1 compatibility Orca creation

For a ready local project-host setup, Episode creation is ordered as follows:

1. Enumerate exact ready local setups without querying unsupported remote
   environments. Select the only row, use the native picker for multiple local
   rows, or honor the exact `id:<setup-id>` bypass. Cancellation and
   noninteractive ambiguity create nothing.
2. Bind a deterministic recursive content digest at implementation admission,
   reject unsupported bundle entries, and persist provisioning ownership with
   that exact digest, setup, and base commit.
3. Create an Orca worktree with no agent, prompt, or `--activate`. Record Orca's
   returned path, stable identity, generated branch, and head.
4. Revalidate the approved source digest, overlay the exact bundle into active
   `.ralph/plans`, verify the copied and promoted bytes plus canonical source,
   and commit the promotion in the Episode worktree. Unrelated safe canonical-main
   advancement may proceed while the worktree remains bound to its captured base.
5. Create one disabled existing-workspace automation using provider
   `prime-agent`, `reuseSession: true`, and the fixed execute assignment. Run it
   manually.
6. Bind exactly one fresh durable Prime Agent root session at the exact
   worktree CWD and one connected, writable, visibly laid-out background tab.
   Require the rendered Prime Agent readiness footer rather than a generic TUI
   or terminal presence.
7. Remove the launch automation and prove that the same tab and pane remain
   visible, connected, writable, and provider-ready.
   Transition ownership to `active`.

The Episode inherits no Conversation transcript. Its fixed execute assignment
carries the exact owning Conversation registry key; the Episode uses that key,
not its own session ID, and verifies the persisted worktree/session binding. It
receives exactly one execute assignment after promotion. Creation sends no initial handoff and no
second daemon prompt. `pi` remains Orca's distinct TUI agent ID; the native
provider is `prime-agent`.

Remote placement is disabled. Current Orca interfaces do not transport an exact
approved local bundle into a remote checkout. Prompt text is not transport.
Prime Claw does not inventory remote setups; an explicit ID outside the ready
local rows fails before mutation and never falls back locally.

## Direct local fallback for both schemas

Direct local creation is permitted only when Orca is definitively unavailable
before external mutation. It creates a fresh Prime Agent session and admits the
same one fixed execute assignment. It does not fork Conversation history.

After any Orca worktree create, automation create/run, assignment, or removal
operation is admitted or has an ambiguous result, the lifecycle remains
Orca-owned. Prime Claw records `uncertain`, preserves resources, and refuses
creation replay or inferred assignment. It never creates a duplicate local fallback. The supported
v1 outcome is operator-guided manual reconciliation, not automatic state-machine
continuation.

Reconciliation uses zero-or-one exact matches in this order: selected setup plus
`worktreeName`; worktree ID plus the deterministic `launchAutomationName`
derived from `operationId`; automation ID plus run history; durable session
ID/file at the exact worktree CWD; and terminal handle plus visual layout.
Routine route refresh for an already `active` Episode remains automatic. An
uncertain record must not be edited back to active, nor may create, run, or prompt
be retried, until the operator has inspected the evidence and explicitly chosen
a bounded recovery or cleanup. A future continuation tool requires separate
scope and approval.

## Guide reinjection after compaction

Prime Agent saves the compaction and rebuilds session messages before awaiting
`session_compact`. For every actual compaction event, the handler reads the one
ownership record. Only the exact owner of an `active` Episode receives one full
`prime-claw-oversee-episode` custom message with `triggerTurn:false`.

Ordinary sessions, Episode sessions, foreign owners, inactive records, and
projects without ownership receive nothing. A later distinct compaction gets
one new message. No duplicate-event journal is needed because Prime Agent emits
one post hook for one saved compaction. The guide references
`goals-and-heartbeats`; that second full skill is not injected.

## Supervision and continuation

The Conversation selects the authority mode and provider from exact ownership
before it reviews a report. Version 1 retains its approved specification/plan
folder. Grandfathered provider-absent/Backlog version 2 binds the exact task
ID/path on the recorded integration branch and in the Episode worktree and keeps
its supported fields as the sole durable contract. Beads version 2 has no task path: review binds the persisted raw task,
provider revision and publication ref, code base/head, and exact Episode
identity, then compares synchronized exact raw task reads from the correct
contexts. Unrelated-task revision descendants alone do not block. Compatible
same-task clarifications and living-plan changes require LLM judgment over exact
before/current fields; genuine semantic conflicts, authority changes, scope
expansion, and product decisions are escalated. Neither provider consults
`.ralph/plans` or becomes a normalized task model. The Conversation checks the
exact candidate, tree, diff, tests, documentation, durable authority, chronology,
and push state, then chooses one bounded disposition from the managed oversight
skill. Retained version-1 compatibility folder Episodes use
`handoff_spec_episode` for the exact idle owner record. Handoff resolves strict
source-location syntax and exact persisted ownership before consulting bundle
storage, so the obsolete promoted future folder may be absent after merge. The
exact owner, active root plan pair, worktree/branch/session/resource identity,
and idle state remain mandatory; missing or mismatched ownership never falls
through. The tool admits ordinary canonical handoff and queues canonical
execute as its sole follow-up. Admission is not completion and uncertain
transport is never retried blindly.

Blocker publication and resume are prompt-led Conversation work. For grandfathered branch-local Backlog version 2, accepting an exact pushed blocker report still runs supported `backlog task edit` on the recorded integration branch in the primary checkout, verifies the bound ID/path and a one-path diff, commits only that task as `Blocked`, and pushes. After the operator accepts the unblock condition, the same exact-task operation restores `In Progress`. After verifying publication, the owner follows the applicable continuation path in `prime-claw-oversee-episode`. The dual-mode blocked skill selects durable ownership before prompt text; active version-2 ownership forces its persisted provider/task mode and never falls back to `.ralph/plans`.

A Beads report or EXPERT conclusion is evidence, not approval. Current
synchronized native status, not the older ownership observation, governs. The
exact owning top-level canonical-primary Conversation binds the persisted
provider/task/owner/worktree/session with no task path. After a context check,
one native pull, complete raw read, and revision/ref/clean proof, it may publish
an accepted pushed blocker only from current `in_progress`: one supported
status-plus-note update guarded by `--if-status in_progress`, one non-force
push, and exact raw `blocked` task/revision/ref/clean proof. The note records the
truthful blocker evidence and exact unblock condition. Already-blocked state is
observed without another publication; later state, a foreign owner, or an
uncertain operation stops without retry, force, raw Dolt writes, or replacement
work.

Only after the operator or accepted evidence clears that recorded condition may
one fresh proof cycle guard `blocked` to `in_progress`, append truthful clearance
evidence, and publish once without force. After verifying publication, follow
the applicable continuation path in `prime-claw-oversee-episode`. For ordinary
handoff, `handoff_task_episode` selects the same owner/resources and reads
current native raw/transport/code/session facts;
it does not impose clean/pushed-code or paired publication-proof eligibility.
It supplies exact previous/current raw views and revisions to
both canonical prompts, then records only factual provider/task/code observations
after the first handoff message is admitted. The previous persisted observation
may truthfully be `blocked`; the current task must be exact `in_progress` with a
meaningful design. Raw inequality is not an approval boundary: the LLM handles
compatible changes and escalates genuine semantic, authority, or scope conflicts.
Guidance never supplies native authority, and no code keeps an artificial
`in_progress` snapshot. Beads readiness, Request Changes, and `Done` use the same
guarded native publication proof described below. Abandonment and cleanup use
the separate native terminal evidence described below, never handoff. The Conversation never routes through
Backlog-only commands for Beads or writes the ownership registry directly.

Persisted active version-1 ownership keeps its frozen-specification/living-plan pair active while blocked and throughout candidate review or revision. An older blocked snapshot with no active pair is not live: only after an explicit operator unblock decision may the blocked skill call `restore_blocked_spec_episode` for the exact owned future-folder identity. The tool requires the blocked specification to match the accepted inventory digest before either file moves, works without the original future source or a task provider, restores the exact readable pair without clobber or mode fallback, and revalidates the same active identity. No-ownership old in-place blocking remains separate.

Candidate review is evidence-led. Before merge readiness, the Conversation verifies provider-reported idle completion of the exact Episode and explicitly proven descendants using current supported Prime Agent list/state responses. Only explicit recursive parent session ID or canonical parent session-file edges prove descendants; both must agree when present. Shared worktree or RLM metadata proves no ownership. Active or unprovably idle work refuses readiness.

Backlog version-2 ownership has two compatible topologies. Provider-absent or
explicit Backlog without revision/evidence remains branch-local. Explicit
Backlog with both fields binds the independent task revision and Git evidence
(or retained legacy view) separately from code. Admission publishes In Progress
in the primary nested clone. Allocation prepares the Episode nested clone
before session creation and binds committed evidence separately from later native
observations. Legacy records and older delivery shapes remain readable. Handoff prepares and reads only the
Episode clone and supplies native/code/session observations for editable-policy
judgment, recording current evidence only after message admission. Conversation
lifecycle updates use the primary nested clone and Episode content updates use its own
nested clone; both commit only task paths and non-force-push
`HEAD:refs/heads/prime-claw/tasks`, while code heads remain separate. Cleanup
removes only its exact Episode clone after owner publication judgment, preserving uncommitted bytes.
Existing ordinary/root/custom Backlog stores never migrate through these paths.

The public `create_task_episode` recovery entry uses the same bounded native
identity lookup as fresh independent Backlog creation. The task ID and path
must match the existing operation before recovery proceeds, without buffering
the primary ticket or selecting new placement.

When resuming an independent Backlog reservation made before Git references
were stored, pre-session recovery checks the original recorded revision and the
fetched published revision in the exact Episode task clone. It also checks a
separate retained local tip when present. Each reference must identify the
same literal committed ticket and native ID. Missing evidence stops recovery
before assignment. The saved snapshot is not a fallback; normal advancement
writes only the verified published reference and the initial assignment receives
references, not copies of the ticket.

A branch-local Backlog status mutation reads exact native ID and path before
editing, and checks the resulting status before committing only that ticket.
The result points to the committed ticket in the code repository. That local
reference does not prove publication. After the existing admission push, the
creation result reports published ticket evidence only if a direct read of the
configured upstream finds the exact status commit. A push error remains a
separate fact; a missing observation does not trigger another push.

For both providers, `handoff_task_episode` targets the exact canonical-primary owner and recorded task/worktree/branch/durable session. Branch-local Backlog supplies exact integration/Episode ticket references. Independent Backlog prepares only the Episode clone and supplies the exact prior/published pair; separately retained local evidence is not publication. Older Backlog pairs remain readable without copying or recapturing them. For Beads, the sender performs one supported native pull/read and retains complete raw task, warning, working-set and local-versus-publication qualifications. Both prompts receive current native/code and session list/state observations. Editable handoff/execute/oversight guidance decides lifecycle status, meaningful plan/design, code publication, idle completion and compatible changes; code does not approve literal-main labels, RLM depth, whole-checkout cleanliness, ancestry or a frozen task/design snapshot. Exact resource collisions, route identity and actual native send results remain mechanical. Only after first-message admission does the callback persist existing factual observations; execute is the sole follow-up. Handoff performs no status, review or terminal work.

Candidate review is evidence-led and branches only after exact owner/provider selection. For grandfathered branch-local Backlog, an accepted complete pushed candidate keeps the existing task-only path: supported CLI `Ready for Merge`, exact ID/path/parent/status and one-path proof, commit/push as `targetHead`, then ordinary integration of that main head into the idle Episode while preserving Episode task content plus only the authorized status. The refreshed clean branch is pushed as `candidateHead`. For Beads, no task-file or status commit exists: `targetHead` is the current clean pushed canonical code HEAD. The Conversation ordinarily integrates that head into the clean idle Episode when needed, pushes, and proves exact branch/local/upstream/direct-remote `candidateHead` plus `targetHead` ancestry before lifecycle mutation. It then freshly proves the exact active owner/provider/task, current native `in_progress`, meaningful raw design, actual task-history/publication and pending-work consequences under editable guidance; performs one guarded `--if-status in_progress` status-plus-note update to `ready_for_merge`; pushes once without force; and verifies actual native task-history inclusion/publication, raw task, revision, ref, note, preserved unrelated fields and remaining working-set facts. The approved touched-table/staged-set multi-issue semantics require consequence review before mutation/commit/push; no clean-working-set gate or per-issue isolation is implied. Both branches show the operator `(taskId, integrationBranch, targetHead, candidateHead)`; Beads also shows factual native evidence. Neither a provider revision nor raw task equality becomes merge authority, and there is no custom Ready publisher, receipt, snapshot, digest, or replay protocol.

Delay changes nothing. Request Changes requires an explicit operator decision and a concrete accepted in-scope finding. Grandfathered Backlog returns only the bound integration-branch task to `In Progress`, verifies and commits only that path, pushes, and ordinarily merges the current target head into the same Episode when needed. It restores the pre-merge Episode task content, applies only the authorized `In Progress` status, lets Git block every other conflict, pushes the refreshed candidate, and then resumes through `handoff_task_episode`. Beads freshly proves current `ready_for_merge`, performs one guarded `--if-status ready_for_merge` update to `in_progress` with a truthful finding note, pushes once without force, proves exact raw/revision/ref/content state, and then hands off the same Episode. Uncertain transport is preserved evidence; it never authorizes retry, force, replay, or replacement resources.

Immediately before Merge, the Conversation rechecks provider-reported idle completion of the exact Episode and explicitly proven descendants, re-reads ownership, and freshly preflights the exact `(taskId, integrationBranch, targetHead, candidateHead)` shown to the operator. The recorded integration branch is clean and operation-free, equals upstream/direct remote and `targetHead`; the exact idle Episode is clean, and branch/local/upstream/direct-remote heads all equal `candidateHead`; and `git merge-base --is-ancestor targetHead candidateHead` succeeds. Backlog must still hold the exact bound task at `Ready for Merge` in both checkouts. Beads must freshly prove exact current native `ready_for_merge`, meaningful raw design, actual task-history inclusion/publication and reviewed pending-work consequences, and unchanged owner/resources; compatible native advances remain LLM evidence rather than an equality gate. Only explicit operator authority for that exact tuple permits ordinary `git merge --ff-only candidateHead`. The Conversation pushes the integration branch normally and proves its local/upstream/direct remote equal `candidateHead` before any terminal mutation. Grandfathered Backlog then sets only the exact task to `Done`, verifies/commits/pushes one task path, and rechecks identity/status. Beads instead performs one guarded `--if-status ready_for_merge` update to `done` with a truthful final-outcome note naming the exact tuple and proven code publication, one non-force push, and actual task-history/publication status and note inclusion, raw task/revision/ref/content, and reviewed remaining working-set facts. If native `Done` fails after code publication, report the exact state and do not replay the merge or lifecycle mutation. Ownership and resources remain active until immediate cleanup verifies removal.

Grandfathered Backlog abandonment is also prompt-led. From the clean pushed integration branch in the primary checkout, after explicit operator confirmation, the Conversation selects only the bound task file from the exact pushed Episode head, reapplies the non-`Done` status and truthful Final Summary with Backlog, archives the task, verifies only the exact active/archive move and no Episode code, commits, and pushes. Git and Backlog report unsafe intermediate state directly. After the pushed terminal result is verified, the Conversation continues immediately to cleanup without a second confirmation.

Independent Backlog readiness, Request Changes, Done, and archive publish only on the disconnected task branch through the primary nested clone; code `targetHead` remains the clean pushed code HEAD. Both nested clones fast-forward to the exact published native revision without mixing task bytes into the code DAG. Ordinary code integration still uses Git when needed. Before terminal cleanup, inspect the Episode clone and judge its local commits, publication and compatibility; preserve uncommitted bytes without a frozen-head approval gate.

Cleanup alone remains a native destructive resource boundary. Immediately after the already operator-authorized terminal integration-target state is committed, pushed, and verified, the Conversation automatically calls `finalize_task_episode` without separate cleanup confirmation. It supplies exact `taskId`, terminal `episodeHead`, truthful merged/abandoned `outcome`, and optional `upstreamDisposition` (`delete` by default, `retain`, or `verify-absent`). The explicit recovery modes apply only to a bound merged Episode under owner guidance. The owner verifies terminal code/provider evidence in editable guidance; the tool returns observations (committed Git references or availability facts for Backlog, not ticket bodies) and targets exact idle resources. Unrelated saved session histories without a live runtime route do not block worktree removal and are preserved; shared CWD or an orphan artifact path never establishes ownership. A foreign live runtime using that CWD still blocks removal. Independent Backlog removes only its exact Episode nested clone after owner history/publication judgment, preserving uncommitted bytes; Beads preserves the shared store/server/history. After read-only nested-history and available native removability checks, it performs the selected upstream action and verifies its result before removing the Episode task clone and runtime, then the worktree and remaining local ref. Locally registered Git-backed worktrees, including local Git-backed Orca, refuse early for checked-out gitlinks or their own admin modules store; this is not a claim about every Orca host or folder route. Later native operations can still refuse, so partial results remain necessary. The integration branch is never deleted. Before local retirement, the configured remote ref must be absent or explicitly retained at the expected Episode head. Orca uses supported nonforced `worktree rm` without `--delete-branch`, after fresh exact clean Git/provider/terminal checks. Any nonzero removal remains a failure, including delete-then-nonzero: fresh readback reports actual partial effects, retains ownership, and stops further removals. The removal command is not retried. Hosts may preserve or remove the local branch; inspect it independently and compare-and-delete only a remaining exact local ref. The already-resolved upstream identity is invocation-local and survives native branch/config loss only in that invocation. Branch cleanup resolves the configured upstream remote/full ref from current Git configuration, requires one unambiguous fetch/push destination, and checks the actual remote head. It deletes the remote ref with an exact expected-head lease and verifies absence before compare-and-deleting the local ref. For a merged, published Done Episode, the owner may explicitly select upfront retention at the expected head or `verify-absent` after separate authorized removal. Neither mode sends a deletion push, including indirectly during local-branch retirement. When existing deletion authority and repository policy permit `gh`/`glab`, the owner may separately use that route after a rejected Git push and independently verify exact-ref absence; this is not a finalizer fallback. Failed or uncertain delivery needs inspection, not blind retry. Unknown, malformed or drifted readback is not resolution. Both refs must be absent, or the upstream explicitly retained at the expected head with the local ref absent, before ownership removal. Success reports `branchDispositions` and fresh resources; retained upstream means `resourcesRemoved: false`, not full removal. Any exact resource already absent is complete; any present resource must match. Missing upstream identity (including a pre-existing absent local branch whose configuration was erased) blocks rather than inferring a remote. Existing ordinary Git configuration is not new cleanup state; no remote identity is persisted by the tool. After verifying all requested dispositions, it atomically removes only the unchanged owner entry. No cleanup head, stage, inactive record, or replay result is stored. Other provider failures return their bounded errors and retain ordinary ownership. The Conversation interprets errors and re-reads current ownership, provider, Git, and selected-provider evidence, including supported Prime Agent list/state responses, before any safe re-invocation with the same exact task, terminal head, and truthful outcome. It does not blindly replay failures or infer success from an absent response. It asks the operator for help only when safe autonomous progress is no longer possible, with the exact blocker and needed action. The tool never retries internally. Busy/foreign runtimes, uncommitted resource bytes, changed resource identity, or non-active ownership block removal; task/archive/publication/code-basis decisions belong to editable guidance. The tool performs no review, task status edit, merge, abandonment, archive, or push.

Later routing refreshes `activeSessionId` from the durable Episode session
ID/file. An exact completed ownership-bridge replay also refreshes a separately
verified later route without changing its task authority or resources; its
previous-route observation still detects intervening ownership-record changes.
Post-cutover provider-migration continuity likewise permits a fresh verified
route for the same idle durable Episode rather than freezing its earlier address.
Terminal cleanup likewise resolves the current route from the exact
permanent ID, canonical session file, and worktree. A different route after
restart/reopen does not change ownership. Cleanup checks the current roster and
idle state again before removal; the saved historical route cannot select an
unrelated session that later reuses it. Orca terminal handles are also refreshable.
Durable session and worktree identities remain authoritative across restarts. Expert review follows
the same disjoint authority selection. Backlog uses the exact bound task fields
at its candidate commit. Beads uses exact persisted/current raw task,
revision/ref, code base/head, and Episode identity evidence without normalizing
it. Retained version-1 compatibility uses its approved specification/plan
folder. It is a normal review of the approved contract, not adversarial red
teaming unless the operator explicitly requests it. Every material finding must
show evidence, realistic impact, violated approved behavior, and a proportionate
repair direction. Speculative hardening and reviewer-invented requirements are
non-blocking. Expert review, bounded goals, and one heartbeat while waiting
remain available; none becomes workspace scheduling or product authority.

## Task-native terminal outcomes and cleanup

Provider-absent/Backlog version-2 outcomes keep their existing ordinary Git and the supported Backlog CLI flow. Beads keeps guarded native Blocked/Resume, readiness, Request Changes, and post-code-publication custom `done`. Explicit abandonment uses the different built-in native `closed` status plus its first-class `close_reason`: after exact task and pushed-Episode-head authority, the Conversation proves current owner/resources, clean code heads and ancestry, and stable published raw task state; runs one `bd close` with the exact task/head/no-merge reason; makes one non-force provider push; and proves `closed`, `closed_at`, reason, preserved task/comments/history, revision, and publication ref. Prime Claw never maps `closed` to canonical `Done` and never merges abandoned code.

Version-2 outcomes use ordinary Git and the selected provider's supported native
CLI under editable oversight guidance. Before calling cleanup-only
`finalize_task_episode` with exact `taskId`, `episodeHead`, and `outcome`, the Conversation judges
current native task/history, code status/heads/ancestry/publication, resources
and the operator-authorized outcome. No second confirmation or approval receipt
is needed. Code no longer repeats semantic terminal status/design, primary-main
cleanliness, paired publication/revision or code-basis rules. Tool text and
details report factual code, history and resource observations, including
resource failures, not terminal proof. Backlog reports committed Git references
or availability facts for the active ticket and, on abandonment, its archive
path, not ticket bodies. Branch-local references use the observed integration
code commit. Independent references use the observed primary task-clone
revision, not a code commit. Independent Backlog also reports clone HEAD,
status and direct-ref facts without synchronizing primary or requiring equal
heads. Beads observes native transport/task once, preserving warnings,
working-set and publication limits.
Actual task-history inclusion remains the LLM's native-CLI duty. Exact owned
identity/collision, idle runtime and explicit descendants, uncommitted resource
bytes, requested-head ref deletion and atomic unchanged-owner removal remain
protected. No shared-store/server deletion, task edit, merge, archive, push,
cleanup-progress state, retry coordinator or retained-folder redesign is added.

### Partial cleanup failure observations

A failed resource operation is not proof that nothing was removed. The normal
`finalize_task_episode` error result preserves the original refusal and adds
`providerTaskObservation.cleanupFailure` with the failing stage and fresh,
read-only resource observations. `resources` contains the fresh snapshot only
when that inspection succeeds. If inspection fails, it is omitted and the
failure reports `availability: "unavailable"` plus the inspection error. The
separately labeled `lastVerifiedResources` is historical context, not current
absence proof. Independent Backlog failures also report a fresh native nested
clone inspection (including its refusal or unavailable evidence).

The report does not retry the action, continue later removals, approve drifted
resources, or remove ownership after a failed retirement step. An operation
that throws to the finalizer stays a failure even if diagnostic readback
observes the resource absent.
The owner must inspect the reported partial state and uncertainty before any
separately authorized continuation. The upstream choices described above do not
add an automatic external-CLI fallback, rollback, or an atomic-preflight guarantee.
The candidate checks known Git registration/lock/dirt (including configured
ignored submodule dirt), Orca identity/terminals, exact session-tree idleness,
and ref identity before destructive cleanup. Git-local removal also refuses
populated submodules that native nonforced Git removal cannot retire; this
restriction is not inferred for Orca hosts. Nested history inspection precedes
the selected upstream action and readback; task-clone and runtime/saved-record
removal follow it. Runtime removal rechecks resource facts and the requested
upstream disposition before descendant and root retirement. A deletion refusal therefore preserves the clone and
runtime unless an earlier independent effect already removed them. Later native
refusals can still leave partial effects: inspect fresh evidence and continue
only the same binding, skipping proven absence without recreating resources.
This is not a prediction of every Orca blocker or a rollback guarantee. Do not
rerun historical live finalizers to test it; use disposable fixtures.

## Active Episode continuity during a confirmed provider switch

Provider migration is a separate initialization/upgrade maintenance action, not
an oversight outcome. Its read-only inspection may report active version-2
owners but changes nothing. After all destination tasks and their complete
native histories are published and re-read, the confirmed operation atomically
replaces only each active owner's provider-native task binding using the proved
immutable mapping. Owner key, operation, code base/head, Episode/session,
worktree/branch, runtime route, Orca resources, and timestamps of resource
creation remain the same. Every active Episode receives the destination store at
the same proved receipt revision before activation.

Missing mappings, duplicate bindings, provider/task drift, foreign ownership,
unsafe Episode worktrees, registry drift, or destination publication drift
refuse before source deletion. If ownership was written and a later pre-cutover
proof fails, exact compare-and-restore rollback is required; concurrent registry
change makes that recovery a visible blocker rather than a guessed repair. The
source stays authoritative until target proof, ownership continuation, a second
source proof, and activation all succeed. Ordinary handoff, review, merge,
abandonment, finalization, and cleanup keep their existing authority boundaries
and continue against the newly selected provider only after cutover.

## Retained version-1 compatibility finalization

After the operator's terminal decision has been carried out and verified,
`finalize_spec_episode(location)` changes only the exact active version-1
ownership record to `inactive`. Active close first verifies the promoted
specification against its accepted inventory digest. The active plan pair remains
in place until that close succeeds. The tool performs no Git operation, plan archival, merge,
abandonment, session stop, worktree removal, branch deletion, or cleanup. Any
legacy plan archival requires separate explicit post-terminal authority. This
repair adds no archival tool, so the plans remain until a later action is
approved. An identical close replay is idempotent. Owner, location, and
nonterminal-state mismatches fail closed.
