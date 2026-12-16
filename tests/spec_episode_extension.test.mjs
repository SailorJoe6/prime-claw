import assert from "node:assert/strict";
import { appendFileSync, closeSync, existsSync, mkdtempSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createHash } from "node:crypto";
import { createServer } from "node:net";

import {
  CliGitAdapter, CliOrcaAdapter, CliTaskEpisodeAdmissionGit, CliTaskEpisodeCleanupGit, DaemonJsonlClient, PrimeSessionPublisher,
  EpisodeStateUncertainError, OrcaMutationUncertainError, OrcaUnavailableError,
  allocateReservedTaskEpisode, bundleContentDigest, commitConversationTaskStatus, createSpecEpisode, createTaskEpisode, handoffSpecEpisode,
  restoreBlockedSpecEpisode, transitionSpecEpisodeToTaskOwnership,
  handoffTaskEpisode, continueTaskEpisodeExecute, resolveBlockedWorkflowAuthority, finalizeTaskEpisodeCleanup, resolveTaskEpisodePlacement,
  verifyActiveTaskEpisodeContinuity,
} from "../src/prime-agent-plugin/extension-support/spec-episode.ts";
import { parseEpisodeOwnership, writeEpisodeOwnership } from "../src/prime-agent-plugin/extension-support/episode-ownership.ts";
import { CliTaskEpisodeCleanupAdapter } from "../src/prime-agent-plugin/extension-support/task-episode-cleanup.ts";
import { exactDirectRemoteBranchHead } from "../src/prime-agent-plugin/extension-support/task-episode-ownership.ts";
import { createReviewedPlanExtension } from "../src/prime-agent-plugin/extensions/reviewed-plan.ts";
import { reconcileLegacySpecificationInventory } from "../src/prime-agent-plugin/extension-support/legacy-specification-inventory.ts";
import { ProcessCommandRunner } from "../src/prime-agent-plugin/extension-support/project-initialization.ts";
import { resolveBacklogTask } from "../src/prime-agent-plugin/extension-support/reviewed-plan-support.ts";
import { prepareTaskHistoryWorkspace, publishTaskHistoryMutation, TASK_HISTORY_REF } from "../src/prime-agent-plugin/extension-support/task-history-workspace.ts";
import { makeBacklogGitEvidence, streamBacklogGitEvidence } from "../src/prime-agent-plugin/extension-support/backlog-git-evidence.ts";

const LOCATION = ".ralph/plans/future/alpha";
function diskFixture() {
  const rawRoot = mkdtempSync(join(tmpdir(), "prime-claw-episode-"));
  execFileSync("git", ["init", "-q", rawRoot]);
  const root = realpathSync(rawRoot);
  mkdirSync(join(root, ".ralph", "plans", "future", "alpha"), { recursive: true });
  writeFileSync(join(root, ".ralph", "plans", "future", "alpha", "SPECIFICATION.md"), "spec");
  writeFileSync(join(root, ".ralph", "plans", "future", "alpha", "EXECUTION_PLAN.md"), "Implement the retained alpha scope.");
  reconcileLegacySpecificationInventory(root, "initialize");
  mkdirSync(join(root, ".agents", "skills", "execute"), { recursive: true });
  writeFileSync(join(root, ".agents", "skills", "execute", "SKILL.md"), `---
name: execute
---
EXECUTE POLICY
`);
  mkdirSync(join(root, ".prime-claw", "workflows"), { recursive: true });
  writeFileSync(join(root, ".prime-claw", "workflows", "handoff.md"), `---
name: handoff
---
HANDOFF POLICY
`);
  const worktree = join(root, "episode-worktree");
  mkdirSync(join(worktree, ".agents", "skills", "execute"), { recursive: true });
  writeFileSync(join(worktree, ".agents", "skills", "execute", "SKILL.md"), `---
name: execute
---
EXECUTE POLICY
`);
  mkdirSync(join(worktree, ".prime-claw", "workflows"), { recursive: true });
  writeFileSync(join(worktree, ".prime-claw", "workflows", "handoff.md"), `---
name: handoff
---
HANDOFF POLICY
`);
  return { root, worktree };
}
function setup(id = "setup-local", hostId = "local", route) {
  return { id, projectId: "project", hostId, path: "/project", displayName: "prime-claw", environmentLabel: hostId, ...(route ? { routingEnvironmentId: route } : {}) };
}
function harness(options = {}) {
  const disk = diskFixture(); const calls = []; const records = new Map();
  // Model the public native journal API, including the synchronous disk row.
  // A public append alone is not proof: failure tests can defer or hide it.
  const ownerSessionFile = join(disk.root, "owner.jsonl");
  const nativeEntries = [];
  writeFileSync(ownerSessionFile, `${JSON.stringify({ type: "session", version: 3, id: "owner", cwd: disk.root })}\n`);
  writeFileSync(join(disk.root, "episode.jsonl"), `${JSON.stringify({ type: "session", version: 3, id: "episode", cwd: disk.worktree })}\n`);
  const appendEntry = (customType, data) => {
    const entry = { type: "custom", id: `observation-${nativeEntries.length + 1}`,
      parentId: nativeEntries.at(-1)?.id ?? null, timestamp: "2026-11-18T00:00:00.000Z", customType,
      data: structuredClone(data) };
    nativeEntries.push(entry);
    appendFileSync(ownerSessionFile, `${JSON.stringify(entry)}\n`);
    calls.push(["append", entry.id]);
  };
  if (options.record) records.set(options.record.ownerSessionId, structuredClone(options.record));
  const wt = { id: `repo::${disk.worktree}`, identity: "wt2:local:one", path: disk.worktree, branch: "JLanders/generated", head: "base", projectSetupId: "setup-local" };
  const git = {
    entries: [{ path: disk.root, branch: "main" }, { path: disk.worktree, branch: wt.branch }],
    repositoryRoot: () => disk.root, head: (path) => path === disk.root ? (options.record?.version === 2 ? options.record.baseRef : "base") : "promoted",
    branch: (path) => path === disk.root ? "main" : wt.branch, worktrees() { return this.entries; },
    createWorktree(_repo, branch, path, base) { calls.push(["local-create", branch, path, base]); mkdirSync(path, { recursive: true }); this.entries.push({ path, branch }); mkdirSync(join(path, ".agents", "skills", "execute"), { recursive: true }); writeFileSync(join(path, ".agents", "skills", "execute", "SKILL.md"), "EXECUTE POLICY"); mkdirSync(join(path, ".prime-claw", "workflows"), { recursive: true }); writeFileSync(join(path, ".prime-claw", "workflows", "handoff.md"), "HANDOFF POLICY"); },
    assertCleanWorktree(path) { calls.push(["clean", path]); },
    pathStatus(path, taskPath) { calls.push(["path-status", path, taskPath]); return ""; },
    commitPromotion(path) { calls.push(["commit", path]); return "promoted"; },
  };
  const filesystem = {
    exists: (path) => options.unavailable ? !String(path).includes("-alpha-episode-") : true,
    hasActiveLegacyPlanFiles: () => options.legacyPlanFiles !== false,
    promoteBundle(path) {
      calls.push(["promote", path]);
      const plans = join(path, ".ralph", "plans"); mkdirSync(plans, { recursive: true });
      writeFileSync(join(plans, "SPECIFICATION.md"), readFileSync(join(disk.root, LOCATION, "SPECIFICATION.md")));
      writeFileSync(join(plans, "EXECUTION_PLAN.md"), readFileSync(join(disk.root, LOCATION, "EXECUTION_PLAN.md")));
    },
  };
  const ownership = {
    read(_root, ownerSessionId) { return ownerSessionId ? records.get(ownerSessionId) ?? null : (records.size <= 1 ? [...records.values()][0] ?? null : null); },
    write(_root, value) { records.set(value.ownerSessionId, structuredClone(value)); calls.push(["ownership", value.status]); },
  };
  const published = { activeSessionId: "route", sessionId: "episode", sessionFile: join(disk.root, "episode.jsonl") };
  let listCount = 0;
  const session = { ...published, cwd: disk.worktree, sessionName: "alpha-episode", isSessionActive: false, isStreaming: false, isCompacting: false, queuedCount: 0 };
  let freshWorktree;
  const publisher = {
    async list() { listCount += 1; return options.list ? options.list(listCount, session) : (listCount === 1 ? [] : [session]); },
    async getState() { return { ...session, cwd: freshWorktree ?? session.cwd, model: { provider: "provider" }, isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null } }; },
    async createFresh(args) { calls.push(["fresh", args]); if (options.record?.version === 2) freshWorktree = args.worktree; await args.onAllocated?.({ sessionId: published.sessionId, sessionFile: published.sessionFile }); return published; },
    async reopen(args) { calls.push(["reopen", args]); return published; },
    async deliverExecute(_route, prompt) { calls.push(["execute", prompt]); },
    async deliverHandoff(_route, handoff, execute, onHandoffAdmitted) {
      if (options.handoffBeforeAdmissionError) throw options.handoffBeforeAdmissionError;
      calls.push(["handoff", handoff, execute]);
      await onHandoffAdmitted?.();
      if (options.handoffAfterAdmissionError) throw options.handoffAfterAdmissionError;
    },
    close() { calls.push(["close"]); },
  };
  const localSetup = setup();
  const orca = {
    async listReadySetups() { calls.push(["setups"]); if (options.unavailable) throw new OrcaUnavailableError("missing"); return options.setups ?? [localSetup]; },
    async createWorktree(args) { calls.push(["orca-create", args]); if (options.createError) throw options.createError; return wt; },
    async showWorktree() { calls.push(["orca-show"]); return wt; },
    async launchTaskTerminal(args) { calls.push(["task-terminal", args]); return "terminal"; },
    async createLaunchAutomation(args) { calls.push(["auto-create", args]); if (options.autoCreateError) throw options.autoCreateError; return "automation"; },
    async runAutomation(id) { calls.push(["auto-run", id]); if (options.runError) throw options.runError; return "run"; },
    async removeAutomation(id) { calls.push(["auto-remove", id]); if (options.removeError) throw options.removeError; },
    async listTerminals() { return options.terminals ?? [{ handle: "terminal", connected: true, writable: true, agentIdentity: "prime-agent", worktreeId: wt.id, worktreePath: wt.path, tabId: "tab", leafId: "leaf", visible: true }]; },
    async readTerminalScreen() { return options.screen ?? { source: "screen", text: "← manage model" }; },
  };
  const ctx = {
    cwd: disk.root, hasUI: options.hasUI ?? true,
    ui: { async select(_title, labels) { calls.push(["picker", labels]); return options.pick?.(labels); } },
    sessionManager: {
      getSessionId: () => "owner", getSessionFile: () => ownerSessionFile, getHeader: () => ({ rlmDepth: 0 }),
      getLeafEntry: () => nativeEntries.at(-1), getEntry: (id) => nativeEntries.find((entry) => entry.id === id),
    },
    model: { provider: "provider", id: "model" },
  };
  return { ...disk, wt, calls, nativeEntries, git, filesystem, ownership, publisher, orca, ctx, deps: { git, filesystem, ownership, publisher, orca, appendEntry, wait: async () => {}, bindingAttempts: 1 }, get record() { return records.get("owner") ?? null; } };
}
function createRetained(f, options = {}) {
  return createSpecEpisode(LOCATION, "tool", f.ctx, f.deps, options);
}

function handoffReferenceFromPrompt(prompt) {
  const matches = [...prompt.matchAll(/<task-handoff-observation-reference>\s*([^]*?)\s*<\/task-handoff-observation-reference>/g)];
  assert.equal(matches.length, 1, "one exact reference per canonical prompt");
  assert.doesNotMatch(prompt, /<(?:provider-task|episode-session)-observation>/);
  return JSON.parse(matches[0][1]);
}

function readHandoffObservation(f, reference, prompts = []) {
  assert.deepEqual(Object.keys(reference).sort(), [
    "schemaVersion", "sessionId", "sessionFile", "entryId", "parentId", "customType", "entrySha256", "bindings",
  ].sort());
  assert.equal(reference.schemaVersion, 1);
  assert.equal(reference.sessionId, "owner");
  assert.equal(reference.sessionFile, f.ctx.sessionManager.getSessionFile());
  assert.equal(reference.customType, "prime-claw-task-handoff-observation");
  const lines = readFileSync(reference.sessionFile, "utf8").trimEnd().split("\n");
  assert.equal(JSON.parse(lines[0]).id, reference.sessionId);
  const matches = lines.filter((line) => JSON.parse(line).id === reference.entryId);
  assert.equal(matches.length, 1, "reference selects one persisted native row, not the latest entry");
  assert.equal(createHash("sha256").update(matches[0], "utf8").digest("hex"), reference.entrySha256);
  const entry = JSON.parse(matches[0]);
  assert.equal(entry.type, "custom");
  assert.equal(entry.customType, reference.customType);
  assert.equal(entry.parentId, reference.parentId);
  assert.deepEqual(entry, f.ctx.sessionManager.getEntry(reference.entryId));
  const record = f.record;
  assert.deepEqual(reference.bindings, {
    ownerSessionId: record.ownerSessionId,
    provider: record.provider ?? "backlog",
    taskId: record.taskId,
    operationId: record.operationId,
    episodeId: record.episodeId,
    episodeSessionFile: record.episodeSessionFile,
    episodeActiveSessionId: record.episodeActiveSessionId,
    worktree: record.worktree,
    branch: record.branch,
    baseRef: record.baseRef,
    integrationBranch: record.integrationBranch ?? "main",
    engine: record.engine,
    ...(record.projectSetupId ? { projectSetupId: record.projectSetupId } : {}),
    ...(record.routingEnvironmentId ? { routingEnvironmentId: record.routingEnvironmentId } : {}),
  });
  assert.equal(entry.data.schemaVersion, 1);
  assert.deepEqual(entry.data.bindings, reference.bindings);
  for (const prompt of prompts) assert.deepEqual(handoffReferenceFromPrompt(prompt), reference);
  return entry.data;
}

const TASK_BASE = "a".repeat(40);
const TASK_INTEGRATION_BRANCH = "stack/reviewed-foundation";
function bindTaskIntegrationBranch(f, branch = TASK_INTEGRATION_BRANCH) {
  const previousBranch = f.git.branch;
  f.git.branch = (path) => path === f.root ? branch : previousBranch(path);
  f.git.entries[0].branch = branch;
}
function taskReservation(overrides = {}) {
  return parseEpisodeOwnership({
    version: 2,
    status: "provisioning",
    operationId: "task-operation-1234",
    engine: "local",
    ownerSessionId: "owner",
    taskId: "PRIMECLAW-10.38",
    taskPath: "backlog/tasks/primeclaw-10.38.md",
    baseRef: TASK_BASE,
    createdAt: "2026-10-13T08:00:00.000Z",
    updatedAt: "2026-10-13T08:00:00.000Z",
    ...overrides,
  });
}
function bindTaskOrcaHead(f) {
  f.orca.createWorktree = async (args) => {
    f.calls.push(["orca-create", args]);
    return { ...f.wt, head: TASK_BASE, projectSetupId: args.setup.id };
  };
}

function activeTaskRecord(f, overrides = {}) {
  const value = {
    ...taskReservation(),
    status: "active",
    worktreeName: "prime-claw-primeclaw-10-38-episode-task-oper",
    worktree: f.worktree,
    branch: f.wt.branch,
    head: TASK_BASE,
    episodeId: "episode",
    episodeSessionFile: join(f.root, "episode.jsonl"),
    episodeActiveSessionId: "route",
    ...overrides,
  };
  if (value.engine === "orca" && !value.terminalHandle) value.terminalHandle = "terminal";
  return parseEpisodeOwnership(value);
}
const BEADS_TASK_ID = "BEADS-42";
const BEADS_REVISION = "a".repeat(32);
const BEADS_TASK_EVIDENCE = {
  id: BEADS_TASK_ID,
  title: "Native handoff",
  status: "in_progress",
  description: "Continue one retained native task",
  design: "Implement the bounded active-Beads handoff route.",
  acceptance_criteria: "One handoff and one execute follow-up.",
  notes: "Retain exact raw evidence.",
};
function activeBeadsTaskRecord(f, overrides = {}) {
  return parseEpisodeOwnership({
    version: 2,
    provider: "beads",
    status: "active",
    operationId: "beads-task-operation",
    engine: "local",
    ownerSessionId: "owner",
    taskId: BEADS_TASK_ID,
    providerRevision: BEADS_REVISION,
    taskEvidence: BEADS_TASK_EVIDENCE,
    baseRef: TASK_BASE,
    createdAt: "2026-10-20T08:00:00.000Z",
    updatedAt: "2026-10-20T08:00:00.000Z",
    worktreeName: "prime-claw-beads-42-episode",
    worktree: f.worktree,
    branch: f.wt.branch,
    head: TASK_BASE,
    episodeId: "episode",
    episodeSessionFile: join(f.root, "episode.jsonl"),
    episodeActiveSessionId: "route",
    ...overrides,
  });
}

function taskSelection(f, overrides = {}) {
  const projectRoot = overrides.projectRoot ?? f.root;
  return {
    taskId: "PRIMECLAW-10.38",
    title: "Task-native lifecycle",
    status: "In Progress",
    implementationPlan: "Implement one bounded lifecycle slice.",
    projectRoot,
    taskPath: join(projectRoot, "backlog", "tasks", "primeclaw-10.38.md"),
    taskPathRelative: "backlog/tasks/primeclaw-10.38.md",
    ...overrides,
  };
}
function boundTaskResolver(f, overrides = {}) {
  return (cwd) => taskSelection(f, { projectRoot: cwd, ...overrides });
}
function commitMainTask(f, status) {
  const relative = "backlog/tasks/primeclaw-10.38.md";
  const taskPath = join(f.root, relative);
  mkdirSync(join(f.root, "backlog", "tasks"), { recursive: true });
  writeFileSync(taskPath, `---\nid: PRIMECLAW-10.38\nstatus: ${status}\n---\n`);
  execFileSync("git", ["-C", f.root, "add", "--", relative]);
  execFileSync("git", ["-C", f.root, "-c", "user.name=Prime Claw Test", "-c", "user.email=test@example.invalid", "commit", "-q", "-m", `commit ${status}`]);
  return { relative, taskPath };
}


function activeLegacyTransitionRecord(f, overrides = {}) {
  const plans = join(f.worktree, ".ralph", "plans");
  mkdirSync(plans, { recursive: true });
  writeFileSync(join(plans, "SPECIFICATION.md"), readFileSync(join(f.root, LOCATION, "SPECIFICATION.md")));
  writeFileSync(join(plans, "EXECUTION_PLAN.md"), readFileSync(join(f.root, LOCATION, "EXECUTION_PLAN.md")));
  return parseEpisodeOwnership({
    version: 1, status: "active", operationId: "legacy-transition", engine: "orca", ownerSessionId: "owner",
    sourceLocation: LOCATION, slug: "alpha", baseRef: "a".repeat(40), bundleDigest: "c".repeat(64),
    createdAt: "2026-10-13T08:00:00.000Z", updatedAt: "2026-10-14T08:00:00.000Z",
    projectSetupId: f.wt.projectSetupId, worktreeId: f.wt.id, worktreeIdentity: f.wt.identity,
    worktree: f.worktree, branch: f.wt.branch, head: "d".repeat(40),
    episodeId: "episode", episodeSessionFile: join(f.root, "episode.jsonl"), episodeActiveSessionId: "route",
    terminalHandle: "terminal",
    ...overrides,
  });
}

function transitionSession(f, overrides = {}) {
  return {
    activeSessionId: "route", sessionId: "episode", sessionFile: join(f.root, "episode.jsonl"),
    cwd: f.worktree, isSessionActive: false, isStreaming: false, isCompacting: false, queuedCount: 0,
    ...overrides,
  };
}

test("ownership bridge preflight proves exact idle session and Orca resources before one transition call", async () => {
  const f = harness();
  const episodeHead = "e".repeat(40), mainHead = "f".repeat(40);
  f.wt.head = episodeHead;
  const legacy = activeLegacyTransitionRecord(f);
  f.ownership.write(f.root, legacy);
  const session = transitionSession(f);
  f.publisher.list = async () => [session];
  const calls = [];
  const result = await transitionSpecEpisodeToTaskOwnership(LOCATION, "PRIMECLAW-10.38", episodeHead, mainHead, true, f.ctx, {
    ...f.deps,
    transitionOwnership(input, dependencies) {
      calls.push({ input, dependencies });
      const { version: _version, sourceLocation: _source, slug: _slug, bundleDigest: _digest, ...preserved } = legacy;
      return {
        record: parseEpisodeOwnership({
          ...preserved, version: 2, taskId: "PRIMECLAW-10.38", taskPath: "backlog/tasks/primeclaw-10.38.md",
        }),
        reused: false, mainHead, episodeHead,
        activeSpecification: { path: ".ralph/plans/SPECIFICATION.md", blob: "1".repeat(40) },
        activeImplementationPlan: { path: ".ralph/plans/EXECUTION_PLAN.md", blob: "2".repeat(40) },
      };
    },
  });
  assert.equal(result.record.version, 2);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].input, {
    projectRoot: f.root, sourceLocation: LOCATION, taskId: "PRIMECLAW-10.38", ownerSessionId: "owner",
    expectedMainHead: mainHead, expectedEpisodeHead: episodeHead,
    expectedPreviousEpisodeActiveSessionId: "route", verifiedCurrentEpisodeActiveSessionId: "route", confirmedReady: true,
  });
  assert.equal(calls[0].dependencies.ownership, f.ownership);
  assert.equal(f.calls.some((entry) => entry[0] === "orca-show"), true);
  assert.equal(f.calls.at(-1)[0], "close");
});

test("ownership bridge preflight atomically forwards the sole idle replacement route and rejects route ambiguity", async () => {
  const f = harness();
  const episodeHead = "e".repeat(40), mainHead = "f".repeat(40), currentRoute = "current-route";
  f.wt.head = episodeHead;
  const legacy = activeLegacyTransitionRecord(f, { episodeActiveSessionId: "old-route" });
  f.ownership.write(f.root, legacy);
  f.publisher.list = async () => [transitionSession(f, { activeSessionId: currentRoute })];
  let inspectedRoute;
  f.publisher.getState = async (route) => {
    inspectedRoute = route;
    return {
      ...transitionSession(f, { activeSessionId: currentRoute }), isBashRunning: false, isRunningTools: false,
      hasRunningRlmChildren: false, unfinishedActionCount: 0,
      sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null },
    };
  };
  let transitionInput;
  const result = await transitionSpecEpisodeToTaskOwnership(LOCATION, "PRIMECLAW-10.38", episodeHead, mainHead, true, f.ctx, {
    ...f.deps,
    transitionOwnership(input) {
      transitionInput = input;
      const { version: _version, sourceLocation: _source, slug: _slug, bundleDigest: _digest, ...preserved } = legacy;
      return {
        record: parseEpisodeOwnership({
          ...preserved, version: 2, taskId: "PRIMECLAW-10.38", taskPath: "backlog/tasks/primeclaw-10.38.md",
          episodeActiveSessionId: input.verifiedCurrentEpisodeActiveSessionId,
        }),
        reused: false, mainHead, episodeHead,
        activeSpecification: { path: ".ralph/plans/SPECIFICATION.md", blob: "1".repeat(40) },
        activeImplementationPlan: { path: ".ralph/plans/EXECUTION_PLAN.md", blob: "2".repeat(40) },
      };
    },
  });
  assert.equal(inspectedRoute, currentRoute);
  assert.equal(transitionInput.expectedPreviousEpisodeActiveSessionId, "old-route");
  assert.equal(transitionInput.verifiedCurrentEpisodeActiveSessionId, currentRoute);
  assert.equal(result.record.episodeActiveSessionId, currentRoute);
  assert.equal(result.record.episodeId, legacy.episodeId);
  assert.equal(result.record.episodeSessionFile, legacy.episodeSessionFile);
  assert.equal(result.record.worktree, legacy.worktree);
  assert.equal(result.record.branch, legacy.branch);
  assert.equal(result.record.ownerSessionId, legacy.ownerSessionId);

  const oldLive = harness(); oldLive.wt.head = episodeHead;
  oldLive.ownership.write(oldLive.root, activeLegacyTransitionRecord(oldLive, { episodeActiveSessionId: "old-route" }));
  oldLive.publisher.list = async () => [
    transitionSession(oldLive, { activeSessionId: currentRoute }),
    { id: "old-route", sessionId: "other-session", sessionFile: join(oldLive.root, "other.jsonl"), cwd: oldLive.worktree },
  ];
  await assert.rejects(transitionSpecEpisodeToTaskOwnership(LOCATION, "PRIMECLAW-10.38", episodeHead, mainHead, true, oldLive.ctx, oldLive.deps), /previous runtime route is still live/);

  const ambiguous = harness(); ambiguous.wt.head = episodeHead;
  ambiguous.ownership.write(ambiguous.root, activeLegacyTransitionRecord(ambiguous, { episodeActiveSessionId: "old-route" }));
  ambiguous.publisher.list = async () => [
    transitionSession(ambiguous, { activeSessionId: currentRoute }),
    transitionSession(ambiguous, { activeSessionId: "second-current-route" }),
  ];
  await assert.rejects(transitionSpecEpisodeToTaskOwnership(LOCATION, "PRIMECLAW-10.38", episodeHead, mainHead, true, ambiguous.ctx, ambiguous.deps), /one unambiguous durable Episode session/);
});

test("ownership bridge preflight rejects busy, foreign-terminal, and non-owner runtime state before transition", async () => {
  const busy = harness(); busy.wt.head = "e".repeat(40); busy.ownership.write(busy.root, activeLegacyTransitionRecord(busy));
  busy.publisher.list = async () => [transitionSession(busy, { isSessionActive: true })];
  let transitions = 0;
  await assert.rejects(transitionSpecEpisodeToTaskOwnership(LOCATION, "PRIMECLAW-10.38", busy.wt.head, "f".repeat(40), true, busy.ctx, {
    ...busy.deps, transitionOwnership() { transitions += 1; throw new Error("must not run"); },
  }), /Episode to be idle/);
  assert.equal(transitions, 0);

  const terminal = harness({ terminals: [{ handle: "foreign", connected: true, writable: true, visible: true, worktreeId: "foreign" }] });
  terminal.wt.head = "e".repeat(40); terminal.ownership.write(terminal.root, activeLegacyTransitionRecord(terminal));
  terminal.publisher.list = async () => [transitionSession(terminal)];
  await assert.rejects(transitionSpecEpisodeToTaskOwnership(LOCATION, "PRIMECLAW-10.38", terminal.wt.head, "f".repeat(40), true, terminal.ctx, {
    ...terminal.deps, transitionOwnership() { transitions += 1; throw new Error("must not run"); },
  }), /terminal evidence/);
  assert.equal(transitions, 0);

  const foreign = harness(); foreign.wt.head = "e".repeat(40);
  foreign.ownership.write(foreign.root, activeLegacyTransitionRecord(foreign, { ownerSessionId: "another-owner" }));
  foreign.publisher.list = async () => [transitionSession(foreign)];
  await assert.rejects(transitionSpecEpisodeToTaskOwnership(LOCATION, "PRIMECLAW-10.38", foreign.wt.head, "f".repeat(40), true, foreign.ctx, {
    ...foreign.deps, transitionOwnership() { transitions += 1; throw new Error("must not run"); },
  }), /ownership is missing/);
  assert.equal(transitions, 0);
});

test("Orca creation promotes before exactly one native execute assignment and removes launcher", async () => {
  const f = harness(); const result = await createRetained(f);
  assert.equal(result.engine, "orca"); assert.equal(result.status, "active"); assert.equal(result.reused, false);
  const names = f.calls.map((call) => call[0]);
  assert.ok(names.indexOf("promote") < names.indexOf("auto-create"));
  assert.ok(names.indexOf("commit") < names.indexOf("auto-create"));
  assert.deepEqual(names.filter((name) => name === "auto-run"), ["auto-run"]);
  assert.equal(names.includes("fresh"), false); assert.equal(names.includes("execute"), false); assert.equal(names.includes("handoff"), false);
  const automation = f.calls.find((call) => call[0] === "auto-create")[1];
  assert.match(automation.prompt, /EXECUTE POLICY/); assert.equal(automation.worktreeId, f.wt.id);
  assert.ok(names.indexOf("auto-remove") < names.lastIndexOf("ownership"));
  assert.equal(f.record.launchAutomationId, undefined); assert.match(f.record.launchAutomationName, /^prime-claw-launch-/);
  assert.equal(f.record.terminalHandle, "terminal");
});

test("single ready setup bypasses picker and passes the owning Conversation key", async () => {
  const f = harness(); await createRetained(f);
  assert.equal(f.calls.some((call) => call[0] === "picker"), false);
  const prompt = f.calls.find((call) => call[0] === "auto-create")[1].prompt;
  assert.match(prompt, /<operator-episode-owner-session>\s*owner\s*<\/operator-episode-owner-session>/);
});

test("multiple setups use stable labeled picker and selected local id", async () => {
  const second = setup("setup-second");
  const f = harness({ setups: [setup(), second], pick: (labels) => labels[1] });
  f.orca.createWorktree = async (args) => { f.calls.push(["orca-create", args]); return { ...f.wt, projectSetupId: second.id }; };
  const result = await createRetained(f);
  assert.equal(result.projectSetupId, second.id);
  assert.match(f.calls.find((call) => call[0] === "picker")[1][1], /id:setup-second/);
});

test("stable host bypass selects exact setup without picker", async () => {
  const second = setup("123e4567-e89b-12d3-a456-426614174000"); const f = harness({ setups: [setup(), second] });
  f.orca.createWorktree = async (args) => ({ ...f.wt, projectSetupId: args.setup.id });
  const result = await createRetained(f, { host: "id:123e4567-e89b-12d3-a456-426614174000" });
  assert.equal(result.projectSetupId, "123e4567-e89b-12d3-a456-426614174000"); assert.equal(f.calls.some((call) => call[0] === "picker"), false);
});

for (const [name, options, pattern] of [
  ["picker cancellation", { setups: [setup(), setup("two")], pick: () => undefined }, /cancelled/],
  ["noninteractive ambiguity", { setups: [setup(), setup("two")], hasUI: false }, /noninteractive/],
  ["zero ready setups", { setups: [] }, /No ready/],
]) test(`${name} creates nothing`, async () => {
  const f = harness(options); await assert.rejects(createRetained(f), pattern);
  assert.equal(f.calls.some((call) => call[0] === "orca-create" || call[0] === "local-create"), false);
  assert.equal(f.record, null);
});

test("remote selection is rejected before mutation and never falls back", async () => {
  const remote = setup("remote", "runtime:env", "env"); const f = harness({ setups: [remote] });
  await assert.rejects(createRetained(f), /Remote Episode placement is disabled/);
  assert.equal(f.calls.some((call) => call[0] === "orca-create" || call[0] === "local-create"), false);
});

test("definitive pre-mutation Orca unavailability uses fresh local fallback once", async () => {
  const f = harness({ unavailable: true }); const result = await createRetained(f);
  assert.equal(result.engine, "local"); assert.equal(result.status, "active");
  assert.equal(f.calls.filter((call) => call[0] === "fresh").length, 1);
  assert.equal(f.calls.filter((call) => call[0] === "execute").length, 1);
  assert.equal(f.calls.some((call) => call[0] === "handoff" || call[0] === "orca-create"), false);
});

test("explicit host never falls back locally when Orca inventory is unavailable", async () => {
  const f = harness({ unavailable: true });
  await assert.rejects(
    createRetained(f, { host: "id:123e4567-e89b-12d3-a456-426614174000" }),
    /Explicit Episode host .* could not be resolved/,
  );
  assert.equal(f.record, null);
  assert.equal(f.calls.some((call) => ["local-create", "fresh", "execute", "orca-create"].includes(call[0])), false);
});

test("local worktree identity is durable before fallback mutation", async () => {
  const f = harness({ unavailable: true });
  f.git.createWorktree = () => { throw new Error("ambiguous local create"); };
  await assert.rejects(createRetained(f), /ambiguous local create/);
  assert.equal(f.record.status, "uncertain");
  assert.match(f.record.worktree, /-alpha-episode-/);
  assert.match(f.record.branch, /^episode\/alpha-/);
  assert.equal(f.record.head, "base");
});

for (const [name, option, value] of [
  ["worktree create", "createError", new OrcaMutationUncertainError("create", "lost")],
  ["automation run", "runError", new OrcaMutationUncertainError("run", "lost")],
  ["automation removal", "removeError", new OrcaMutationUncertainError("remove", "lost")],
]) test(`${name} uncertainty preserves one record and never falls back`, async () => {
  const f = harness({ [option]: value }); await assert.rejects(createRetained(f));
  assert.equal(f.record.status, "uncertain"); assert.equal(f.record.engine, "orca");
  assert.equal(f.calls.some((call) => call[0] === "local-create"), false);
  if (option === "removeError") { assert.equal(f.record.episodeId, "episode"); assert.equal(f.record.launchAutomationId, "automation"); }
});

test("active replay refreshes route without source-folder dependence or assignment replay", async () => {
  const f0 = harness(); const active = await createRetained(f0);
  const f = harness({ record: { ...active, reused: undefined }, list: () => [{ sessionId: "episode", sessionFile: active.episodeSessionFile, cwd: active.worktree }] });
  f.git.entries = [{ path: f.root, branch: "main" }, { path: active.worktree, branch: active.branch }];
  f.filesystem.exists = () => true; f.orca.showWorktree = async () => ({ ...f.wt, id: active.worktreeId, identity: active.worktreeIdentity, path: active.worktree, branch: active.branch, projectSetupId: active.projectSetupId, head: active.head });
  rmSync(join(f.root, ".ralph", "plans", "future", "alpha"), { recursive: true, force: true });
  const result = await createSpecEpisode(LOCATION, "tool", f.ctx, f.deps);
  assert.equal(result.reused, true); assert.equal(f.calls.some((call) => ["setups", "orca-create", "local-create", "auto-run", "execute", "handoff"].includes(call[0])), false);
  for (const key of ["operationId", "episodeId", "episodeSessionFile", "worktree", "branch", "engine", "projectSetupId"]) assert.equal(result[key], active[key]);
  assert.equal(f.calls.some((call) => call[0] === "reopen"), true);
});

test("active replay persists an already-live replacement route without reopening", async () => {
  const f0 = harness(); const active = await createRetained(f0);
  const replacement = { ...active, episodeActiveSessionId: "old-route", reused: undefined };
  const f = harness({ record: replacement, list: () => [{ activeSessionId: "replacement-route", sessionId: "episode", sessionFile: active.episodeSessionFile, cwd: active.worktree }] });
  f.git.entries = [{ path: f.root, branch: "main" }, { path: active.worktree, branch: active.branch }];
  f.filesystem.exists = () => true;
  f.orca.showWorktree = async () => ({ ...f.wt, id: active.worktreeId, identity: active.worktreeIdentity, path: active.worktree, branch: active.branch, projectSetupId: active.projectSetupId, head: active.head });
  const result = await createRetained(f);
  assert.equal(result.reused, true); assert.equal(result.episodeActiveSessionId, "replacement-route");
  assert.equal(f.record.episodeActiveSessionId, "replacement-route");
  assert.equal(f.calls.some((call) => ["reopen", "execute", "handoff", "fresh"].includes(call[0])), false);
});

test("uncertain replay never replays assignment", async () => {
  const f = harness({ record: { version: 1, status: "uncertain", operationId: "op", engine: "local", ownerSessionId: "owner", sourceLocation: LOCATION, slug: "alpha", baseRef: "base", bundleDigest: "0".repeat(64), createdAt: "x", updatedAt: "x", uncertaintyReason: "lost" } });
  await assert.rejects(createRetained(f), /No assignment was replayed/);
  assert.equal(f.calls.some((call) => ["auto-run", "execute", "fresh"].includes(call[0])), false);
});

test("task-native ownership blocks retained folder admission without resource mutation", async () => {
  const f = harness({ record: {
    version: 2, status: "provisioning", operationId: "task-op", engine: "local", ownerSessionId: "owner",
    taskId: "PRIMECLAW-10.38", taskPath: "backlog/tasks/task.md", baseRef: "a".repeat(40),
    createdAt: "x", updatedAt: "x",
  } });
  await assert.rejects(createRetained(f), /task-native episode ownership conflicts/);
  assert.equal(f.calls.some((call) => ["setups", "orca-create", "local-create", "fresh", "execute"].includes(call[0])), false);
});

test("handoff uses exact active ownership and queues canonical execute only after quiescence", async () => {
  const f0 = harness(); const active = await createRetained(f0);
  const f = harness({ record: { ...active, reused: undefined }, list: () => [{ activeSessionId: "route", sessionId: "episode", sessionFile: active.episodeSessionFile, cwd: active.worktree, isSessionActive: false, isStreaming: false, isCompacting: false, queuedCount: 0 }] });
  f.git.entries = [{ path: f.root, branch: "main" }, { path: active.worktree, branch: active.branch }];
  f.orca.showWorktree = async () => ({ ...f.wt, id: active.worktreeId, identity: active.worktreeIdentity, path: active.worktree, branch: active.branch, projectSetupId: active.projectSetupId, head: active.head });
  f.publisher.getState = async () => ({ activeSessionId: "route", sessionId: "episode", sessionFile: active.episodeSessionFile, isSessionActive: false, isStreaming: false, isCompacting: false, isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null } });
  const result = await handoffSpecEpisode(LOCATION, "fix accepted defect", f.ctx, f.deps);
  assert.equal(result.handoffDelivery, "prompt"); assert.equal(result.executeDelivery, "followUp");
  const call = f.calls.find((value) => value[0] === "handoff"); assert.match(call[1], /fix accepted defect/); assert.match(call[2], /EXECUTE POLICY/);
  assert.match(call[1], /<operator-episode-owner-session>\s*owner\s*<\/operator-episode-owner-session>/);
  assert.match(call[2], /<operator-episode-owner-session>\s*owner\s*<\/operator-episode-owner-session>/);
});

test("retained handoff uses exact ownership when the obsolete promoted source folder is absent", async () => {
  const created = harness(); const active = await createRetained(created);
  const f = harness({
    record: { ...active, reused: undefined },
    list: () => [{ activeSessionId: "route", sessionId: "episode", sessionFile: active.episodeSessionFile, cwd: active.worktree, isSessionActive: false, isStreaming: false, isCompacting: false, queuedCount: 0 }],
  });
  f.git.entries = [{ path: f.root, branch: "main" }, { path: active.worktree, branch: active.branch }];
  f.orca.showWorktree = async () => ({ ...f.wt, id: active.worktreeId, identity: active.worktreeIdentity, path: active.worktree, branch: active.branch, projectSetupId: active.projectSetupId, head: active.head });
  f.publisher.getState = async () => ({ activeSessionId: "route", sessionId: "episode", sessionFile: active.episodeSessionFile, isSessionActive: false, isStreaming: false, isCompacting: false, isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null } });
  useDiskLegacyGate(f);
  mkdirSync(join(active.worktree, ".ralph", "plans"), { recursive: true });
  writeFileSync(join(active.worktree, ".ralph", "plans", "SPECIFICATION.md"), "spec");
  writeFileSync(join(active.worktree, ".ralph", "plans", "EXECUTION_PLAN.md"), "active plan\n");
  rmSync(join(f.root, ".ralph", "plans", "future", "alpha"), { recursive: true, force: true });
  assert.equal(existsSync(join(f.root, ".ralph", "plans", "future", "alpha")), false);
  assert.equal(existsSync(join(active.worktree, ".ralph", "plans", "SPECIFICATION.md")), true);
  assert.equal(existsSync(join(active.worktree, ".ralph", "plans", "EXECUTION_PLAN.md")), true);

  const result = await handoffSpecEpisode(LOCATION, "continue exact retained Episode", f.ctx, f.deps);
  assert.equal(result.sourceLocation, LOCATION);
  assert.equal(result.episodeId, active.episodeId);
  assert.equal(f.calls.filter((call) => call[0] === "handoff").length, 1);

  await assert.rejects(handoffSpecEpisode(".ralph/plans/future/../alpha", "invalid", f.ctx, f.deps), /Invalid future-plan source location/);
  await assert.rejects(handoffSpecEpisode(".ralph/plans/future/beta", "mismatch", f.ctx, f.deps), /conflicts on sourceLocation/);

  const missing = harness({ record: null });
  rmSync(join(missing.root, ".ralph", "plans", "future", "alpha"), { recursive: true, force: true });
  await assert.rejects(handoffSpecEpisode(LOCATION, "missing ownership", missing.ctx, missing.deps), /No durable episode ownership exists/);
});

test("retained handoff rejects a changed promoted specification before delivery", async () => {
  const created = harness(); const active = await createRetained(created);
  const f = harness({ record: { ...active, reused: undefined }, list: () => [{ activeSessionId: "route", sessionId: "episode", sessionFile: active.episodeSessionFile, cwd: active.worktree, isSessionActive: false, isStreaming: false, isCompacting: false, queuedCount: 0 }] });
  f.git.entries = [{ path: f.root, branch: "main" }, { path: active.worktree, branch: active.branch }];
  f.orca.showWorktree = async () => ({ ...f.wt, id: active.worktreeId, identity: active.worktreeIdentity, path: active.worktree, branch: active.branch, projectSetupId: active.projectSetupId, head: active.head });
  writeFileSync(join(active.worktree, ".ralph", "plans", "SPECIFICATION.md"), "changed\n");
  await assert.rejects(handoffSpecEpisode(LOCATION, "continue", f.ctx, f.deps), /changed after grandfathering/);
  assert.equal(f.calls.some((call) => call[0] === "handoff"), false);
});

test("legacy active replay and handoff require the promoted active plan pair", async () => {
  const createdHarness=harness(); const active=await createRetained(createdHarness);
  const replay=harness({ record:{...active,reused:undefined}, legacyPlanFiles:false, list:()=>[{sessionId:"episode",sessionFile:active.episodeSessionFile,cwd:active.worktree}] });
  replay.git.entries=[{path:replay.root,branch:"main"},{path:active.worktree,branch:active.branch}]; replay.filesystem.exists=()=>true;
  replay.orca.showWorktree=async()=>({...replay.wt,id:active.worktreeId,identity:active.worktreeIdentity,path:active.worktree,branch:active.branch,projectSetupId:active.projectSetupId,head:active.head});
  await assert.rejects(createRetained(replay),/ownership is not live.*active specification and implementation plan/);
  assert.equal(replay.calls.some(call=>["reopen","execute","handoff"].includes(call[0])),false);

  const handoff=harness({ record:{...active,reused:undefined}, legacyPlanFiles:false, list:(_count,session)=>[session] });
  handoff.git.entries=[{path:handoff.root,branch:"main"},{path:active.worktree,branch:active.branch}];
  handoff.orca.showWorktree=async()=>({...handoff.wt,id:active.worktreeId,identity:active.worktreeIdentity,path:active.worktree,branch:active.branch,projectSetupId:active.projectSetupId,head:active.head});
  await assert.rejects(handoffSpecEpisode(LOCATION,"resume",handoff.ctx,handoff.deps),/ownership is not live.*active specification and implementation plan/);
  assert.equal(handoff.calls.some(call=>["reopen","handoff"].includes(call[0])),false);
});

function useDiskLegacyGate(f) {
  f.filesystem.hasActiveLegacyPlanFiles = (worktree) => existsSync(join(worktree,".ralph/plans/SPECIFICATION.md"))
    && (existsSync(join(worktree,".ralph/plans/IMPLEMENTATION_PLAN.md")) || existsSync(join(worktree,".ralph/plans/EXECUTION_PLAN.md")));
}
function writeBlockedLegacyPair(f, planName = "EXECUTION_PLAN.md") {
  const plans=join(f.worktree,".ralph/plans");
  for (const name of ["SPECIFICATION.md","IMPLEMENTATION_PLAN.md","EXECUTION_PLAN.md"]) rmSync(join(plans,name),{force:true});
  const blocked=join(plans,"blocked");mkdirSync(blocked,{recursive:true});
  writeFileSync(join(blocked,"SPECIFICATION.md"),"spec");
  writeFileSync(join(blocked,planName),"recorded blocker and unblock condition\n");
}
function writeActiveLegacyPair(f) {
  const plans=join(f.worktree,".ralph/plans");mkdirSync(plans,{recursive:true});
  writeFileSync(join(plans,"SPECIFICATION.md"),"spec");
  writeFileSync(join(plans,"EXECUTION_PLAN.md"),"active plan\n");
}

test("operator-cleared blocked pair restores and continues the same version-one Episode after its source is absent", async () => {
  const f=harness();await createRetained(f);f.calls.length=0;useDiskLegacyGate(f);writeBlockedLegacyPair(f);
  const identity=structuredClone(f.record);
  rmSync(join(f.root, ".ralph", "plans", "future", "alpha"), { recursive: true, force: true });
  const restored=await restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps);
  assert.equal(restored.restored,true);assert.equal(restored.episodeId,identity.episodeId);assert.equal(restored.worktree,identity.worktree);
  assert.equal(existsSync(join(f.worktree,".ralph/plans/SPECIFICATION.md")),true);
  assert.equal(existsSync(join(f.worktree,".ralph/plans/EXECUTION_PLAN.md")),true);
  assert.deepEqual(f.record,identity);

  const continued=await handoffSpecEpisode(LOCATION,"operator accepted the recorded unblock",f.ctx,f.deps);
  assert.equal(continued.episodeId,identity.episodeId);assert.equal(continued.episodeActiveSessionId,identity.episodeActiveSessionId);
  assert.deepEqual(f.record,identity);
  assert.equal(f.calls.filter(call=>call[0]==="handoff").length,1);
  assert.equal(f.calls.some(call=>["fresh","reopen","execute","promote","local-create","orca-create","ownership"].includes(call[0])),false);
});

test("completed version-one candidate remains live through review and bounded revision handoff", async () => {
  const f=harness();await createRetained(f);f.calls.length=0;useDiskLegacyGate(f);writeActiveLegacyPair(f);
  const identity=structuredClone(f.record), plan=join(f.worktree,".ralph/plans/EXECUTION_PLAN.md");
  appendFileSync(plan,"candidate completed; active for review\n");
  const accepted=await handoffSpecEpisode(LOCATION,"accepted candidate advance",f.ctx,f.deps);
  appendFileSync(plan,"accepted bounded review revision\n");
  const revised=await handoffSpecEpisode(LOCATION,"implement accepted revision",f.ctx,f.deps);
  assert.equal(accepted.episodeId,identity.episodeId);assert.equal(revised.episodeId,identity.episodeId);
  assert.equal(accepted.episodeActiveSessionId,identity.episodeActiveSessionId);assert.equal(revised.episodeActiveSessionId,identity.episodeActiveSessionId);
  assert.deepEqual(f.record,identity);
  assert.equal(f.calls.filter(call=>call[0]==="handoff").length,2);
  assert.equal(f.calls.some(call=>["fresh","execute","promote","local-create","orca-create","ownership"].includes(call[0])),false);
});

test("blocked-pair restore rejects missing authority, wrong mode, unsafe files, and collisions", async (t) => {
  await t.test("explicit operator decision is required before mutation",async()=>{
    const f=harness();await createRetained(f);useDiskLegacyGate(f);writeBlockedLegacyPair(f);
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,false,f.ctx,f.deps),/explicit unblock decision/);
    assert.equal(existsSync(join(f.worktree,".ralph/plans/blocked/SPECIFICATION.md")),true);
  });
  await t.test("changed blocked specification is rejected before either file moves",async()=>{
    const f=harness();await createRetained(f);useDiskLegacyGate(f);writeBlockedLegacyPair(f);
    writeFileSync(join(f.worktree,".ralph/plans/blocked/SPECIFICATION.md"),"changed\n");
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/changed after grandfathering/);
    assert.equal(existsSync(join(f.worktree,".ralph/plans/blocked/SPECIFICATION.md")),true);
    assert.equal(existsSync(join(f.worktree,".ralph/plans/SPECIFICATION.md")),false);
  });
  await t.test("missing ownership never falls through",async()=>{
    const f=harness();useDiskLegacyGate(f);writeBlockedLegacyPair(f);
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/No durable episode ownership/);
  });
  await t.test("version two ownership never enters folder recovery",async()=>{
    const f=harness();f.ownership.write(f.root,activeTaskRecord(f));useDiskLegacyGate(f);writeBlockedLegacyPair(f);
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/task-native episode ownership conflicts/);
  });
  await t.test("foreign owner and inactive ownership fail closed",async()=>{
    const foreign=harness();await createRetained(foreign);useDiskLegacyGate(foreign);writeBlockedLegacyPair(foreign);
    foreign.ctx.sessionManager.getSessionId=()=>"other";
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,foreign.ctx,foreign.deps),/No durable episode ownership/);
    const inactive=harness();await createRetained(inactive);useDiskLegacyGate(inactive);writeBlockedLegacyPair(inactive);inactive.ownership.write(inactive.root,{...inactive.record,status:"inactive"});
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,inactive.ctx,inactive.deps),/requires active version-1 ownership/);
  });
  await t.test("worktree mismatch fails before moving files",async()=>{
    const f=harness();await createRetained(f);useDiskLegacyGate(f);writeBlockedLegacyPair(f);f.git.entries=[{path:f.root,branch:"main"}];
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/missing or different worktree/);
    assert.equal(existsSync(join(f.worktree,".ralph/plans/blocked/SPECIFICATION.md")),true);
  });
  await t.test("canonical-main and Orca identity drift fail before moving files",async()=>{
    const wrongBranch=harness();await createRetained(wrongBranch);useDiskLegacyGate(wrongBranch);writeBlockedLegacyPair(wrongBranch);wrongBranch.git.branch=()=>"feature";
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,wrongBranch.ctx,wrongBranch.deps),/canonical primary main checkout/);
    const wrongOrca=harness();await createRetained(wrongOrca);useDiskLegacyGate(wrongOrca);writeBlockedLegacyPair(wrongOrca);wrongOrca.orca.showWorktree=async()=>({...wrongOrca.wt,identity:"foreign"});
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,wrongOrca.ctx,wrongOrca.deps),/Orca worktree identity/);
    assert.equal(existsSync(join(wrongOrca.worktree,".ralph/plans/blocked/SPECIFICATION.md")),true);
  });
  await t.test("incomplete or empty blocked pair is rejected",async()=>{
    const incomplete=harness();await createRetained(incomplete);useDiskLegacyGate(incomplete);writeBlockedLegacyPair(incomplete);const blocked=join(incomplete.worktree,".ralph/plans/blocked");rmSync(join(blocked,"EXECUTION_PLAN.md"),{force:true});
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,incomplete.ctx,incomplete.deps),/exactly one implementation plan/);
    const empty=harness();await createRetained(empty);useDiskLegacyGate(empty);writeBlockedLegacyPair(empty);writeFileSync(join(empty.worktree,".ralph/plans/blocked/EXECUTION_PLAN.md"),"");
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,empty.ctx,empty.deps),/(?:readable non-empty regular specification|changed after grandfathering)/);
  });
  await t.test("ambiguous plan spelling is rejected",async()=>{
    const f=harness();await createRetained(f);useDiskLegacyGate(f);writeBlockedLegacyPair(f);writeFileSync(join(f.worktree,".ralph/plans/blocked/IMPLEMENTATION_PLAN.md"),"second plan\n");
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/exactly one implementation plan/);
  });
  await t.test("symlinked blocked input is rejected",async()=>{
    const f=harness();await createRetained(f);useDiskLegacyGate(f);writeBlockedLegacyPair(f);unlinkSync(join(f.worktree,".ralph/plans/blocked/SPECIFICATION.md"));symlinkSync(join(f.root,".ralph/plans/future/alpha/SPECIFICATION.md"),join(f.worktree,".ralph/plans/blocked/SPECIFICATION.md"));
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/(?:readable non-empty regular specification|changed after grandfathering)/);
  });
  await t.test("symlinked lifecycle directory is rejected",async()=>{
    const f=harness();await createRetained(f);useDiskLegacyGate(f);writeBlockedLegacyPair(f);const blocked=join(f.worktree,".ralph/plans/blocked"), external=join(f.root,"external-blocked");rmSync(blocked,{recursive:true,force:true});mkdirSync(external);writeFileSync(join(external,"SPECIFICATION.md"),"blocked spec\n");writeFileSync(join(external,"EXECUTION_PLAN.md"),"blocked plan\n");symlinkSync(external,blocked,"dir");
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/(?:real in-worktree lifecycle directories|changed after grandfathering)/);
    assert.equal(existsSync(join(external,"SPECIFICATION.md")),true);
  });
  await t.test("active destination collision is rejected without overwrite",async()=>{
    const f=harness();await createRetained(f);useDiskLegacyGate(f);writeBlockedLegacyPair(f);const activeSpec=join(f.worktree,".ralph/plans/SPECIFICATION.md");mkdirSync(join(f.worktree,".ralph/plans"),{recursive:true});writeFileSync(activeSpec,"partial active spec\n");
    await assert.rejects(restoreBlockedSpecEpisode(LOCATION,true,f.ctx,f.deps),/destination collision or partial active pair/);
    assert.equal(readFileSync(activeSpec,"utf8"),"partial active spec\n");
    assert.equal(existsSync(join(f.worktree,".ralph/plans/blocked/SPECIFICATION.md")),true);
    assert.equal(existsSync(join(f.worktree,".ralph/plans/blocked/EXECUTION_PLAN.md")),true);
  });
});

// Transport-focused mocks do not model a Git store. Only these tests stub the
// evidence verifier; the committed continuation fixtures exercise the real one.
function mockedBacklogEvidence(commit, path = "tasks/primeclaw-10.38.md") {
  return { kind: "backlog-git", repository: { topology: "independent", identity: "1".repeat(64) }, commit, path };
}
function mockedBranchLocalEvidence(commit, path = "backlog/tasks/primeclaw-10.38.md") {
  return { kind: "backlog-git", repository: { topology: "branch-local", identity: "2".repeat(64) }, commit, path };
}
function branchLocalHandoffHarness(options) {
  const f = harness(options);
  f.git.head = (path) => path === f.root ? TASK_BASE : "b".repeat(40);
  f.deps.verifyBacklogEvidence = async (selected, commit, path, taskId) => {
    assert.ok([f.root, f.worktree].includes(selected.root));
    assert.deepEqual(selected, { root: selected.root, topology: "branch-local", remote: null });
    assert.equal(commit, f.git.head(selected.root));
    assert.equal(path, "backlog/tasks/primeclaw-10.38.md");
    assert.equal(taskId, "PRIMECLAW-10.38");
    return mockedBranchLocalEvidence(commit, path);
  };
  f.deps.taskResolver = () => { throw new Error("continuation must not read a mutable native view"); };
  return f;
}
function mockedBacklogPreparation(f, head) {
  return { status: "prepared", storeDir: join(f.worktree, "backlog"), remote: "origin", publishedHead: head, head };
}
async function mockVerifyBacklogEvidence(selected, commit, path, taskId) {
  assert.equal(selected.topology, "independent");
  assert.equal(selected.remote, "origin");
  assert.equal(path, "tasks/primeclaw-10.38.md");
  assert.equal(taskId, "PRIMECLAW-10.38");
  return mockedBacklogEvidence(commit, path);
}

// Scripted informed-owner invocation. Policy eligibility is not a code classifier.
function executeOnlyHarness(provider = "backlog", options = {}) {
  const f = provider === "grandfathered" ? branchLocalHandoffHarness({ list: (_count, session) => [session] })
    : harness({ list: (_count, session) => [session] });
  const taskId = provider === "beads" ? BEADS_TASK_ID : "PRIMECLAW-10.38";
  const raw = (phase) => ({
    ...BEADS_TASK_EVIDENCE, design: `Current accepted ${phase} plan`, notes: `partial effect retained ${phase}`,
    unknownRaw: { phase, nullable: null, nested: [false, 0, "原文", { tail: "z".repeat(40_000) }] },
  });
  const previous = provider === "backlog" ? mockedBacklogEvidence("c".repeat(40))
    : provider === "grandfathered" ? mockedBranchLocalEvidence(TASK_BASE) : raw("previous");
  const current = provider === "backlog" ? mockedBacklogEvidence("d".repeat(40))
    : provider === "grandfathered" ? mockedBranchLocalEvidence("b".repeat(40)) : raw("current");
  const initial = provider === "beads" ? activeBeadsTaskRecord(f, { taskEvidence: previous })
    : activeTaskRecord(f, provider === "grandfathered" ? {} : {
      provider: "backlog", providerRevision: "c".repeat(40), taskEvidence: previous,
    });
  f.ownership.write(f.root, initial);
  f.git.head = (path) => path === f.worktree ? "b".repeat(40) : TASK_BASE;
  const events = [];
  const write = f.ownership.write;
  f.ownership.write = (repo, value) => { events.push("current-factual-write"); write(repo, value); };
  f.publisher.deliverExecute = async (route, prompt) => {
    assert.deepEqual(f.record, initial, "do not optimistically advance before admission");
    f.calls.push(["execute", prompt]); events.push("new-execute-admitted");
    return { activeSessionId: route, execute: { outcome: "admitted" } };
  };
  const dependencies = {
    ...f.deps,
    now: () => "2026-11-20T19:00:00Z",
    prepareEpisodeTaskHistory(input) {
      events.push("provider-prepared"); assert.equal(input.targetWorktree, f.worktree); assert.equal(input.primaryRoot, f.root);
      return mockedBacklogPreparation(f, "d".repeat(40));
    },
    verifyBacklogEvidence: provider === "grandfathered" ? f.deps.verifyBacklogEvidence : mockVerifyBacklogEvidence,
    taskRunner: noBufferedBacklogRunner(),
    advanceBeadsEvidence(input) {
      events.push("provider-prepared");
      const target = parseEpisodeOwnership({ ...initial, providerRevision: "d".repeat(32),
        taskEvidence: current, head: input.episodeHead, updatedAt: "2026-11-20T19:00:00Z" });
      return { record: target, previousProviderRevision: initial.providerRevision,
        currentProviderRevision: target.providerRevision, previousTaskEvidence: previous, currentTaskEvidence: current,
        synchronization: { status: 0, stdout: "native pull complete", stderr: "warning retained" },
        preparation: { status: "ready", nativeUnknown: null },
        commit() { f.ownership.write(f.root, target); return target; } };
    },
    ...options,
  };
  f.calls.length = 0;
  return { f, taskId, initial, previous, current, events, dependencies };
}

function registeredExecuteOnly(h, additional = {}) {
  const tools = new Map();
  createReviewedPlanExtension({ ...h.dependencies,
    conversationAfterHandoff() { throw new Error("execute-only must not invoke after-handoff compaction"); },
    ...additional,
  })({ registerCommand() {}, registerTool(tool) { tools.set(tool.name, tool); }, on() {},
    sendUserMessage() { throw new Error("no ordinary chat or compaction send"); }, async sendMessage() {} });
  const tool = tools.get("handoff_task_episode");
  assert.deepEqual(tool.parameters.properties.mode.enum, ["execute-only"]);
  return tool.execute("new-execute", { taskId: h.taskId, mode: "execute-only", guidance: "ONE current accepted EXECUTE focus" }, undefined, undefined, h.f.ctx);
}

test("execute-only registered operation preserves provider shapes, current focus and single admission before factual write", async (t) => {
  for (const provider of ["backlog", "beads", "grandfathered"]) await t.test(provider, async () => {
    const h = executeOnlyHarness(provider), { f } = h;
    unlinkSync(join(f.worktree, ".prime-claw/workflows/handoff.md")); // loader must not require it
    const result = await registeredExecuteOnly(h);
    assert.equal(result.isError, undefined, result.content[0].text);
    assert.equal(result.details.mode, "execute-only"); assert.equal(result.details.factualUpdate, "completed");
    assert.equal(result.details.delivery.execute.outcome, "admitted");
    assert.equal(Object.hasOwn(result.details, "conversationCompaction"), false);
    assert.equal(Object.hasOwn(result.details, "handoffDelivery"), false);
    const execute = f.calls.filter(([kind]) => kind === "execute"); assert.equal(execute.length, 1);
    assert.match(execute[0][1], /<skill name="execute"/);
    assert.match(execute[0][1], /<operator-execute-guidance>\s*ONE current accepted EXECUTE focus\s*<\/operator-execute-guidance>/);
    assert.doesNotMatch(execute[0][1], /operator-compaction-guidance|HANDOFF POLICY|<skill name="handoff"/);
    const observation = readHandoffObservation(f, result.details.observationReference, [execute[0][1]]);
    assert.deepEqual(observation.providerTaskObservation.currentTaskEvidence, h.current);
    assert.deepEqual(observation.providerTaskObservation[provider === "grandfathered" ? "mainTaskEvidence" : "previousTaskEvidence"], h.previous);
    assert.deepEqual(observation.episodeSessionObservation.descendants, []);
    for (const key of Object.keys(h.initial)) {
      if (!["head", "updatedAt", "providerRevision", "taskEvidence"].includes(key)) assert.deepEqual(f.record[key], h.initial[key], key);
    }
    assert.deepEqual(Object.keys(f.record).sort(), Object.keys(h.initial).sort(), "grandfathered shape gains no invented fields");
    assert.equal(f.record.head, "b".repeat(40));
    assert.ok(h.events.indexOf("current-factual-write") > h.events.indexOf("new-execute-admitted"));
    assert.equal(f.nativeEntries.length, 1);
    for (const output of [execute[0][1], JSON.stringify(result)]) {
      assert.ok(output.length < 12_000); assert.doesNotMatch(output, /partial effect retained|raw comment|unknownRaw/);
    }
    assert.equal(f.calls.some(([kind]) => ["handoff", "fresh", "reopen", "orca-create", "local-create", "auto-run"].includes(kind)), false);
  });
});

test("execute-only captures raw explicitly proven descendants, not CWD siblings or idle booleans", async () => {
  const h = executeOnlyHarness(), { f } = h;
  const root = transitionSession(f, { unknownRoot: { keep: null } });
  const child = { sessionId: "child", activeSessionId: "child-route", sessionFile: join(f.root,"child.jsonl"),
    parentSessionId: root.sessionId, parentActiveSessionId: "route", cwd: f.worktree, unknownChild: [null, false] };
  const saved = { id: "saved-not-a-route", lifecycle: "archived", sessionId: "saved", sessionFile: join(f.root,"saved.jsonl"), parentSessionId: "child", unknownSaved: null };
  const sibling = { sessionId: "foreign", activeSessionId: "foreign-route", sessionFile: join(f.root,"foreign.jsonl"), cwd: f.worktree };
  const rootState = { ...await f.publisher.getState(), unknownRootState: { queued: null } };
  const childState = { ...child, sessionActions: { queuedCount: 0, steering: [], followUps: [], nativeUnknown: null },
    unfinishedActionCount: 0, unknownState: ["whole", null] };
  f.publisher.list = async () => [root, child, sibling, saved];
  const stateReads = [];
  f.publisher.getState = async (route) => { stateReads.push(route); return route === "route" ? rootState : childState; };
  const result = await registeredExecuteOnly(h); assert.equal(result.isError, undefined, result.content[0].text);
  const observed = readHandoffObservation(f, result.details.observationReference).episodeSessionObservation;
  assert.deepEqual(observed, { session: root, state: rootState, descendants: [{session:child,state:childState},{session:saved}] });
  assert.deepEqual(stateReads,["route","child-route"]);
  assert.equal(Object.hasOwn(observed.descendants[1], "state"), false, "missing live state remains absent, not idle");
});

test("execute-only excludes route-only and same-CWD rows from durable descendants", async () => {
  const h = executeOnlyHarness(), { f } = h;
  const root = transitionSession(f);
  const routeOnly = { id: "route-only-route", activeSessionId: "route-only-route", sessionId: "route-only",
    sessionFile: join(f.root, "route-only.jsonl"), parentActiveSessionId: root.activeSessionId, cwd: f.worktree };
  const sibling = { id: "sibling-route", activeSessionId: "sibling-route", sessionId: "sibling",
    sessionFile: join(f.root, "sibling.jsonl"), cwd: f.worktree };
  const rootState = await f.publisher.getState();
  const stateReads = [];
  f.publisher.list = async () => [root, routeOnly, sibling];
  f.publisher.getState = async (route) => { stateReads.push(route); assert.equal(route, root.activeSessionId); return rootState; };
  const result = await registeredExecuteOnly(h);
  assert.equal(result.isError, undefined, result.content[0].text);
  const observed = readHandoffObservation(f, result.details.observationReference).episodeSessionObservation;
  assert.deepEqual(observed.descendants, []);
  assert.deepEqual(stateReads, [root.activeSessionId]);
  assert.equal(f.calls.filter(([kind]) => kind === "execute").length, 1);
});

test("execute-only follows durable parent ID/file edges recursively despite stale transient parent routes", async () => {
  const h = executeOnlyHarness(), { f } = h;
  const root = transitionSession(f);
  const child = { id: "child-route", activeSessionId: "child-route", sessionId: "child", sessionFile: join(f.root,"child.jsonl"),
    parentSessionId: root.sessionId, parentSessionPath: root.sessionFile, parentActiveSessionId: "old-root-route", unknownChild: null };
  const savedById = { sessionId: "saved-by-id", sessionFile: join(f.root,"saved-by-id.jsonl"),
    parentSessionId: child.sessionId, parentActiveSessionId: "old-child-route" };
  const savedByFile = { sessionId: "saved-by-file", sessionFile: join(f.root,"saved-by-file.jsonl"),
    parentSessionPath: savedById.sessionFile, parentActiveSessionId: "old-saved-route" };
  const rootState = await f.publisher.getState();
  const childState = { ...child, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [] } };
  const stateReads = [];
  // Reverse durable order to exercise recursive traversal rather than list placement.
  f.publisher.list = async () => [savedByFile, savedById, child, root];
  f.publisher.getState = async (route) => { stateReads.push(route); return route === root.activeSessionId ? rootState : childState; };
  const result = await registeredExecuteOnly(h);
  assert.equal(result.isError, undefined, result.content[0].text);
  const observed = readHandoffObservation(f, result.details.observationReference).episodeSessionObservation;
  assert.deepEqual(observed.descendants, [{ session: child, state: childState }, { session: savedById }, { session: savedByFile }]);
  assert.deepEqual(stateReads, [root.activeSessionId, child.activeSessionId]);
  assert.equal(f.calls.filter(([kind]) => kind === "execute").length, 1);
});

test("execute-only retains a native inactive nonarchived live-lifecycle descendant with state absent", async () => {
  const h = executeOnlyHarness(), { f } = h;
  const root = transitionSession(f);
  // Pinned summaryForInactiveSession: id is the durable ID, not a resident route.
  const saved = { id: "saved-durable-id", sessionId: "saved-durable-id", sessionFile: join(f.root,"saved.jsonl"),
    lifecycle: "live", activity: "idle", isSessionActive: false, messageCount: 2,
    parentSessionId: root.sessionId, parentSessionPath: root.sessionFile, nativeUnknown: { keep: null } };
  const rootState = await f.publisher.getState();
  const stateReads = [];
  f.publisher.list = async () => [root, saved];
  f.publisher.getState = async (route) => {
    stateReads.push(route);
    if (route !== root.activeSessionId) throw new Error("saved durable session is not resident");
    return rootState;
  };
  const result = await registeredExecuteOnly(h);
  assert.equal(result.isError, undefined, result.content[0].text);
  const observed = readHandoffObservation(f, result.details.observationReference).episodeSessionObservation;
  assert.deepEqual(observed, { session: root, state: rootState, descendants: [{ session: saved }] });
  assert.equal(Object.hasOwn(observed.descendants[0], "state"), false);
  assert.deepEqual(stateReads, [root.activeSessionId]);
  assert.equal(f.nativeEntries.length, 1);
  assert.equal(f.calls.filter(([kind]) => kind === "execute").length, 1);
  assert.equal(result.details.factualUpdate, "completed");
});

test("execute-only preserves same durable session on a natively resolved changed route without reopening or rebinding", async () => {
  const h = executeOnlyHarness(), { f } = h;
  f.publisher.list = async () => [transitionSession(f, { activeSessionId: "current-route" })];
  const originalState = await f.publisher.getState();
  f.publisher.getState = async (route) => ({ ...originalState, activeSessionId: route });
  const result = await registeredExecuteOnly(h); assert.equal(result.isError, undefined, result.content[0].text);
  assert.equal(result.details.episodeActiveSessionId, "current-route");
  assert.equal(result.details.observationReference.bindings.episodeActiveSessionId, "current-route");
  assert.equal(f.record.episodeActiveSessionId, h.initial.episodeActiveSessionId, "no route or identity rebinding in factual provider/code write");
  assert.equal(f.calls.some(([kind]) => ["reopen", "fresh"].includes(kind)), false);
});

test("execute-only stops new refusal, uncertainty or unproved admission without optimistic factual writes or resend", async (t) => {
  for (const outcome of ["refused", "uncertain", "void"]) await t.test(outcome, async () => {
    const h = executeOnlyHarness("beads"), { f } = h; let sends = 0;
    f.publisher.deliverExecute = async (route) => {
      sends += 1;
      if (outcome === "void") return;
      throw Object.assign(new EpisodeStateUncertainError("native send stopped"), { delivery: { activeSessionId: route, execute: { outcome } } });
    };
    const result = await registeredExecuteOnly(h);
    assert.equal(result.isError, true); assert.equal(result.details.factualUpdate, "not_attempted");
    assert.equal(result.details.delivery.execute.outcome, outcome === "void" ? "uncertain" : outcome);
    assert.deepEqual(f.record, h.initial); assert.equal(sends, 1);
    assert.equal(h.events.includes("current-factual-write"), false);
  });
});

test("execute-only preserves admitted work and actual post-admission write effects without resend", async (t) => {
  for (const partial of [false, true]) await t.test(partial ? "write then throw" : "throw before write", async () => {
    const h = executeOnlyHarness(), { f } = h; const write = f.ownership.write;
    f.ownership.write = (repo, record) => { if (partial) write(repo,record); throw new Error("factual write failed"); };
    const result = await registeredExecuteOnly(h);
    assert.equal(result.isError, true); assert.equal(result.details.delivery.execute.outcome, "admitted");
    assert.equal(result.details.factualUpdate, "failed"); assert.match(result.content[0].text,/partial effects/);
    assert.equal(f.calls.filter(([kind]) => kind === "execute").length, 1);
    assert.deepEqual(f.record.taskEvidence, partial ? h.current : h.previous);
    assert.equal(f.record.operationId, h.initial.operationId);
  });
});

test("execute-only preparation and exact identity failures do not send or roll back actual preparation effects", async (t) => {
  for (const [label, mutate] of [
    ["provider preparation/publication failed", (h) => { h.dependencies.prepareEpisodeTaskHistory = () => {
      h.events.push("preparation-effect-retained"); return { status: "blocked", code: "native-publication-unavailable", detail: "fixture failure" }; }; }],
    ["exact owner missing", (h) => { h.f.ctx.sessionManager.getSessionId = () => "foreign-owner"; }],
    ["foreign session", (h) => { h.f.publisher.list = async () => [transitionSession(h.f, {sessionId:"foreign"})]; }],
    ["no explicit root route", (h) => { h.f.publisher.list = async () => [transitionSession(h.f, { lifecycle: "live", activeSessionId: undefined })]; }],
    ["ambiguous descendant parent", (h) => { const root = transitionSession(h.f); h.f.publisher.list = async () => [root,
      {sessionId:"child",sessionFile:join(h.f.root,"child.jsonl"),parentSessionId:"episode",parentSessionPath:"/foreign"}]; }],
    ["native evidence unavailable", (h) => { h.dependencies.appendEntry = undefined; }],
  ]) await t.test(label, async () => {
    const h = executeOnlyHarness(); mutate(h);
    await assert.rejects(continueTaskEpisodeExecute(h.taskId,"accepted",h.f.ctx,h.dependencies));
    assert.deepEqual(h.f.record,h.initial);
    assert.equal(h.f.calls.some(([kind]) => ["execute","handoff","reopen","fresh"].includes(kind)),false);
    if (label.startsWith("provider")) assert.ok(h.events.includes("preparation-effect-retained"));
  });
});

test("task-native handoff continues the exact idle Episode with task-bound handoff and execute", async () => {
  const f = branchLocalHandoffHarness({ list: (_count, session) => [session] });
  f.ownership.write(f.root, activeTaskRecord(f));
  f.ownership.write(f.root, activeTaskRecord(f, {
    ownerSessionId: "other-owner", taskId: "PRIMECLAW-10.39", taskPath: "backlog/tasks/primeclaw-10.39.md",
    operationId: "other-operation", worktree: join(f.root, "other-worktree"), branch: "other-branch",
    episodeId: "other-episode", episodeSessionFile: join(f.root, "other.jsonl"), episodeActiveSessionId: "other-route",
  }));
  const result = await handoffTaskEpisode(
    "PRIMECLAW-10.38",
    "resume the accepted in-scope revision",
    f.ctx,
    f.deps,
  );
  assert.equal(result.taskId, "PRIMECLAW-10.38");
  assert.equal(result.episodeId, "episode");
  assert.equal(result.episodeActiveSessionId, "route");
  const call = f.calls.find((value) => value[0] === "handoff");
  assert.match(call[1], /resume the accepted in-scope revision/);
  assert.match(call[1], /<operator-episode-task>\s*PRIMECLAW-10\.38\s*<\/operator-episode-task>/);
  assert.match(call[2], /<operator-episode-task>\s*PRIMECLAW-10\.38\s*<\/operator-episode-task>/);
  assert.match(call[1], /<operator-episode-owner-session>\s*owner\s*<\/operator-episode-owner-session>/);
  assert.match(call[2], /<operator-episode-owner-session>\s*owner\s*<\/operator-episode-owner-session>/);
  assert.match(call[2], /EXECUTE POLICY/);
  assert.doesNotMatch(call[2], /resume the accepted in-scope revision/);
  const observation = readHandoffObservation(f, result.observationReference, call.slice(1));
  assert.equal(observation.episodeSessionObservation.session.sessionId, "episode");
  assert.equal(f.nativeEntries.length, 1);
  assert.equal(f.calls.some((value) => ["fresh", "execute", "promote", "local-create", "orca-create"].includes(value[0])), false);
});

test("task-native handoff retains its non-main integration target as that branch advances", async () => {
  const f = branchLocalHandoffHarness({ list: (_count, session) => [session] });
  bindTaskIntegrationBranch(f);
  const initial = activeTaskRecord(f, { integrationBranch: TASK_INTEGRATION_BRANCH });
  f.ownership.write(f.root, initial);
  let targetHead = "c".repeat(40);
  const episodeHead = "b".repeat(40);
  f.git.head = (path) => path === f.root ? targetHead : episodeHead;
  for (const nextTargetHead of [targetHead, "d".repeat(40)]) {
    targetHead = nextTargetHead;
    const result = await handoffTaskEpisode("PRIMECLAW-10.38", "", f.ctx, f.deps);
    const { providerTaskObservation } = readHandoffObservation(f, result.observationReference);
    assert.deepEqual(providerTaskObservation.mainTaskEvidence, mockedBranchLocalEvidence(nextTargetHead));
    assert.deepEqual(providerTaskObservation.currentTaskEvidence, mockedBranchLocalEvidence(episodeHead));
    assert.equal(f.record.integrationBranch, TASK_INTEGRATION_BRANCH);
    assert.equal(f.record.baseRef, TASK_BASE);
    assert.equal(f.record.branch, initial.branch);
    assert.equal(f.record.episodeId, initial.episodeId);
    assert.equal(f.git.branch(f.root), TASK_INTEGRATION_BRANCH);
  }
  assert.equal(f.calls.filter(([kind]) => kind === "handoff").length, 2);
  assert.equal(f.calls.some(([kind]) => ["fresh", "execute", "local-create", "orca-create"].includes(kind)), false);
});

test("registered active Beads handoff delivers owner-authored published design and notes observations to the existing workflow", async () => {
  const f = harness({ list: (_count, session) => [session] });
  bindTaskIntegrationBranch(f);
  const initial = activeBeadsTaskRecord(f, { integrationBranch: TASK_INTEGRATION_BRANCH });
  f.ownership.write(f.root, initial);
  f.calls.length = 0;
  const currentHead = "b".repeat(40);
  const publishedRevision = "b".repeat(32);
  const currentEvidence = {
    ...BEADS_TASK_EVIDENCE,
    design: "Owner-authored published design update.",
    notes: "Owner-authored published notes update.",
  };
  f.git.head = (path) => path === f.worktree ? currentHead : "main-head";
  let advanceInput;
  const advanceBeadsEvidence = (input) => {
    advanceInput = structuredClone(input);
    f.calls.push(["advance", input]);
    const advanced = parseEpisodeOwnership({
      ...f.record,
      providerRevision: publishedRevision,
      taskEvidence: currentEvidence,
      head: input.episodeHead,
      updatedAt: "2026-10-20T09:00:00.000Z",
    });
    return {
      record: advanced,
      previousProviderRevision: input.previousProviderRevision,
      currentProviderRevision: publishedRevision,
      previousTaskEvidence: input.previousTaskEvidence,
      currentTaskEvidence: currentEvidence,
      commit() { f.ownership.write(f.root, advanced); return advanced; },
    };
  };
  const tools = new Map();
  createReviewedPlanExtension({ ...f.deps, advanceBeadsEvidence })({
    registerCommand() {},
    registerTool(tool) { tools.set(tool.name, tool); },
    on() {},
    sendUserMessage() {},
    async sendMessage() {},
  });
  const toolResult = await tools.get("handoff_task_episode").execute(
    "handoff", { taskId: BEADS_TASK_ID, guidance: "bounded continuation focus" }, undefined, undefined, f.ctx,
  );
  const result = toolResult.details;
  assert.equal(toolResult.isError, undefined);
  assert.match(toolResult.content[0].text, /handoff admitted/);
  assert.equal(result.admitted, true);
  assert.equal(result.taskId, BEADS_TASK_ID);
  assert.deepEqual(advanceInput, {
    projectRoot: f.root,
    ownerSessionId: "owner",
    taskId: BEADS_TASK_ID,
    previousProviderRevision: BEADS_REVISION,
    previousTaskEvidence: BEADS_TASK_EVIDENCE,
    episodeHead: currentHead,
  });
  assert.equal(Object.hasOwn(advanceInput, "guidance"), false);
  assert.equal(f.record.providerRevision, publishedRevision);
  assert.deepEqual(f.record.taskEvidence, currentEvidence);
  assert.equal(f.record.head, currentHead);
  for (const key of [
    "operationId", "engine", "ownerSessionId", "taskId", "baseRef", "integrationBranch", "worktreeName", "worktree",
    "branch", "episodeId", "episodeSessionFile", "episodeActiveSessionId",
  ]) assert.deepEqual(f.record[key], initial[key], key);
  const deliveries = f.calls.filter((call) => call[0] === "handoff");
  assert.equal(deliveries.length, 1);
  assert.ok(f.calls.findIndex((call) => call[0] === "advance") < f.calls.findIndex((call) => call[0] === "handoff"));
  assert.match(deliveries[0][1], /bounded continuation focus/);
  assert.match(deliveries[0][1], /<operator-episode-task>\s*BEADS-42\s*<\/operator-episode-task>/);
  assert.match(deliveries[0][2], /<operator-episode-task>\s*BEADS-42\s*<\/operator-episode-task>/);
  assert.doesNotMatch(deliveries[0][2], /bounded continuation focus/);
  const observation = readHandoffObservation(f, result.observationReference, deliveries[0].slice(1));
  assert.deepEqual(observation.providerTaskObservation.previousTaskEvidence, BEADS_TASK_EVIDENCE);
  assert.deepEqual(observation.providerTaskObservation.currentTaskEvidence, currentEvidence);
  assert.equal(observation.episodeSessionObservation.session.sessionId, initial.episodeId);
  assert.equal(observation.episodeSessionObservation.state.activeSessionId, initial.episodeActiveSessionId);
  assert.equal(f.nativeEntries.length, 1, "identity-only preflight must not capture an observation");
  assert.equal(Object.hasOwn(result, "providerTaskObservation"), false);
  assert.equal(f.calls.filter(([kind]) => kind === "append").length, 1);
  assert.ok(f.calls.findIndex(([kind]) => kind === "append") < f.calls.findIndex(([kind]) => kind === "handoff"));
  for (const prompt of deliveries[0].slice(1)) {
    assert.equal(prompt.includes(JSON.stringify(currentEvidence)), false);
    assert.equal(prompt.includes(JSON.stringify(BEADS_TASK_EVIDENCE)), false);
    assert.doesNotMatch(prompt, /records observations, not semantic acceptance or a new authority/);
  }
  assert.equal(f.calls.some((call) => ["fresh", "execute", "orca-create"].includes(call[0])), false);
});

test("registered active Beads handoff delivers compatible outside same-task native changes without another authorization interface", async () => {
  const f = harness({ list: (_count, session) => [session] });
  const longTailMarker = "provider-native-long-tail-marker-9f6d8d1f";
  const previous = {
    ...BEADS_TASK_EVIDENCE,
    provider_native_tail: {
      marker: longTailMarker,
      opaque_values: ["previous-tail-alpha", { nested: "previous-tail-omega" }],
    },
  };
  const initial = activeBeadsTaskRecord(f, { taskEvidence: previous });
  f.ownership.write(f.root, initial);
  f.calls.length = 0;
  const currentHead = "b".repeat(40);
  const currentProviderRevision = "b".repeat(32);
  const current = {
    ...previous,
    notes: "Compatible outside same-task note for the existing approved scope.",
    provider_native_tail: {
      ...previous.provider_native_tail,
      current_only: "current-tail-zeta",
    },
  };
  f.git.head = (path) => path === f.worktree ? currentHead : "main-head";
  const advanceBeadsEvidence = (input) => {
    f.calls.push(["advance", input]);
    const advanced = parseEpisodeOwnership({
      ...f.record,
      providerRevision: currentProviderRevision,
      taskEvidence: current,
      head: input.episodeHead,
      updatedAt: "2026-10-20T09:00:00.000Z",
    });
    return {
      record: advanced,
      previousProviderRevision: input.previousProviderRevision,
      currentProviderRevision,
      previousTaskEvidence: input.previousTaskEvidence,
      currentTaskEvidence: current,
      commit() { f.ownership.write(f.root, advanced); return advanced; },
    };
  };
  const tools = new Map();
  createReviewedPlanExtension({ ...f.deps, advanceBeadsEvidence })({
    registerCommand() {},
    registerTool(tool) { tools.set(tool.name, tool); },
    on() {},
    sendUserMessage() {},
    async sendMessage() {},
  });
  const toolResult = await tools.get("handoff_task_episode").execute(
    "handoff", { taskId: BEADS_TASK_ID, guidance: "continue compatible scope" }, undefined, undefined, f.ctx,
  );
  const result = toolResult.details;
  assert.equal(toolResult.isError, undefined);
  assert.match(toolResult.content[0].text, /handoff admitted/);
  assert.equal(result.admitted, true);
  assert.equal(result.handoffDelivery, "prompt");
  assert.equal(result.executeDelivery, "followUp");
  assert.deepEqual(f.record.taskEvidence, current);
  const deliveries = f.calls.filter((call) => call[0] === "handoff");
  assert.equal(deliveries.length, 1);
  const observation = readHandoffObservation(f, result.observationReference, deliveries[0].slice(1));
  assert.deepEqual(observation.providerTaskObservation.previousTaskEvidence, previous);
  assert.deepEqual(observation.providerTaskObservation.currentTaskEvidence, current);
  assert.equal(observation.providerTaskObservation.previousProviderRevision, BEADS_REVISION);
  assert.equal(observation.providerTaskObservation.currentProviderRevision, currentProviderRevision);
  assert.equal(observation.providerTaskObservation.currentTaskEvidence.provider_native_tail.marker, longTailMarker);
  assert.equal(f.nativeEntries.length, 1);
  for (const prompt of deliveries[0].slice(1)) assert.equal(prompt.includes(longTailMarker), false);
  assert.equal(f.calls.some((call) => ["execute", "reopen"].includes(call[0])), false);
});

function noBufferedBacklogRunner() {
  const runner = new ProcessCommandRunner();
  return { run(command, args, options) {
    assert.notEqual(command, "backlog", "continuation must not request full native task JSON through the command runner");
    return runner.run(command, args, options);
  } };
}

function committedBacklogContinuation(t, overrides = {}) {
  const f = harness({ list: (_count, session) => [session] });
  t.after(() => rmSync(f.root, { recursive: true, force: true }));
  const taskId = "PRIMECLAW-1", path = "tasks/primeclaw-1 - Continuation.md";
  const storeDir = join(f.worktree, ".backlog");
  const remoteUrl = join(f.root, "fixture-remote.git");
  const git = (...args) => execFileSync("git", ["-C", storeDir, ...args], { encoding: "utf8" }).trim();
  execFileSync("git", ["init", "-q", "--bare", remoteUrl]);
  execFileSync("git", ["init", "-q", "-b", "prime-claw/tasks", storeDir]);
  git("remote", "add", "origin", remoteUrl);
  git("config", "user.name", "Fixture"); git("config", "user.email", "fixture@example.invalid");
  mkdirSync(join(storeDir, "tasks"));
  writeFileSync(join(storeDir, "config.yml"), "project_name: Fixture\ntask_prefix: PRIMECLAW\nremote_operations: false\ncheck_active_branches: false\n");
  writeFileSync(join(f.worktree, "backlog.config.yml"), "project_name: Fixture\ntask_prefix: PRIMECLAW\nbacklog_directory: .backlog\nremote_operations: false\ncheck_active_branches: false\n");
  const selected = { root: storeDir, topology: "independent", remote: "origin" };
  const ref = (commit) => ({ kind: "backlog-git", commit, path, repository: {
    topology: "independent", identity: createHash("sha256").update(`remote:${remoteUrl}`).digest("hex"),
  } });
  const publishedHead = () => execFileSync("git", ["--git-dir", remoteUrl, "rev-parse", TASK_HISTORY_REF], { encoding: "utf8" }).trim();
  const commit = (marker, { large = false, id = taskId, publish = true, at = path } = {}) => {
    // Put the ID beyond the old fixed window, in a native-parsed YAML header.
    const header = `---\ntitle: Continuation${large ? ` ${"h".repeat(70_000)}` : ""}\nid: ${id}\nstatus: In Progress\n---\n`;
    if (large) assert.ok(Buffer.byteLength(header.split("\nid:")[0]) > 64 * 1024);
    const bytes = Buffer.from(`${header}\n## Description\n\n${marker}-early-原文🙂\n${"x".repeat(large ? 1_100_000 : 10)}\n${marker}-late-終端🚀\n`);
    if (large) assert.ok(bytes.length > 1024 * 1024);
    mkdirSync(dirname(join(storeDir, at)), { recursive: true });
    writeFileSync(join(storeDir, at), bytes);
    git("add", "."); git("commit", "-qm", marker);
    const oid = git("rev-parse", "HEAD");
    if (publish) git("push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
    return { oid, bytes, evidence: ref(oid) };
  };
  const dependencies = { ...f.deps, taskRunner: noBufferedBacklogRunner(),
    prepareEpisodeTaskHistory({ primaryRoot, targetWorktree }) {
      assert.equal(primaryRoot, f.root); assert.equal(targetWorktree, f.worktree);
      return { status: "prepared", storeDir, remote: "origin", publishedHead: publishedHead(), head: git("rev-parse", "HEAD") };
    },
    conversationAfterHandoff: async () => ({ outcome: "skipped", reason: "fixture" }),
    ...overrides,
  };
  const tools = new Map();
  createReviewedPlanExtension(dependencies)({ registerCommand() {}, registerTool(tool) { tools.set(tool.name, tool); },
    on() {}, sendUserMessage() {}, async sendMessage() {} });
  const run = (mode) => tools.get("handoff_task_episode").execute("continuation", {
    taskId, guidance: "accepted bounded focus", ...(mode ? { mode } : {}),
  }, undefined, undefined, f.ctx);
  const bind = (taskEvidence, providerRevision) => {
    const initial = activeTaskRecord(f, { taskId, taskPath: `.backlog/${path}`, provider: "backlog", providerRevision, taskEvidence });
    f.ownership.write(f.root, initial);
    f.calls.length = 0;
    return initial;
  };
  return { f, storeDir, taskId, path, selected, git, commit, bind, run };
}

async function assertCommittedContinuationBytes(selected, taskId, evidence, expected) {
  const windows = [];
  let offset = 0;
  for await (const window of streamBacklogGitEvidence(selected, evidence, taskId)) {
    assert.equal(window.offset, offset);
    assert.equal(window.totalBytes, expected.length);
    assert.ok(window.bytes.length > 0 && window.bytes.length <= 4096);
    offset += window.bytes.length;
    windows.push(window.bytes);
  }
  assert.equal(offset, expected.length);
  assert.deepEqual(Buffer.concat(windows), expected, "historical evidence includes the exact UTF-8 tail and long line");
}

function assertNativeContinuationExceedsSyncBuffer(h) {
  const out = join(h.f.root, "fixture-native-size.json");
  const fd = openSync(out, "w");
  try {
    execFileSync("backlog", ["task", "view", "--json", "--", h.taskId], {
      cwd: h.f.worktree, stdio: ["ignore", fd, "pipe"],
    });
  } finally { closeSync(fd); }
  assert.ok(statSync(out).size > 1024 * 1024, "real native JSON exceeds the old synchronous buffer");
  unlinkSync(out);
}

test("registered owned Backlog handoff accepts alias setup inventory without changing Episode resources", async (t) => {
  const h = committedBacklogContinuation(t), { f } = h;
  const current = h.commit("alias-continuation");
  const local = h.bind(current.evidence, current.oid);
  const initial = parseEpisodeOwnership({ ...local, engine: "orca", projectSetupId: f.wt.projectSetupId,
    worktreeId: f.wt.id, worktreeIdentity: f.wt.identity, terminalHandle: "terminal" });
  f.ownership.write(f.root, initial);
  f.calls.length = 0;
  const alias = join(f.root, "repository-alias");
  symlinkSync(f.root, alias, "dir");
  const inventory = new CliOrcaAdapter((args) => {
    assert.deepEqual(args, ["project", "setups", "--json"]);
    f.calls.push(["setup-inventory"]);
    return JSON.stringify({ ok: true, result: { setups: [{ id: initial.projectSetupId,
      projectId: "fixture-project", path: alias, setupState: "ready" }] } });
  });
  f.orca.listReadySetups = (repo) => inventory.listReadySetups(repo);
  const prompts = [];
  f.publisher.deliverHandoff = async (route, handoff, execute, onHandoffAdmitted) => {
    assert.equal(route, initial.episodeActiveSessionId);
    f.calls.push(["handoff", handoff, execute]);
    prompts.push(handoff);
    await onHandoffAdmitted?.();
    prompts.push(execute);
  };
  const result = await h.run();
  assert.equal(result.isError, undefined, result.content[0].text);
  assert.equal(result.details.episodeId, initial.episodeId);
  assert.equal(result.details.episodeActiveSessionId, initial.episodeActiveSessionId);
  assert.equal(f.calls.filter(([kind]) => kind === "setup-inventory").length, 1);
  assert.equal(f.calls.filter(([kind]) => kind === "handoff").length, 1);
  assert.equal(prompts.length, 2, "one canonical handoff plus its sole execute follow-up");
  assert.match(prompts[0], /HANDOFF POLICY/); assert.match(prompts[1], /EXECUTE POLICY/);
  const observation = readHandoffObservation(f, result.details.observationReference, prompts);
  assert.equal(observation.episodeSessionObservation.session.sessionId, initial.episodeId);
  assert.equal(observation.episodeSessionObservation.state.activeSessionId, initial.episodeActiveSessionId);
  for (const key of ["operationId", "engine", "ownerSessionId", "taskId", "baseRef", "worktree", "branch",
    "projectSetupId", "worktreeId", "worktreeIdentity", "terminalHandle", "routingEnvironmentId",
    "episodeId", "episodeSessionFile", "episodeActiveSessionId"]) assert.deepEqual(f.record[key], initial[key], key);
  assert.equal(f.calls.some(([kind]) => ["fresh", "execute", "reopen", "promote", "local-create", "orca-create",
    "task-terminal", "auto-create", "auto-run"].includes(kind)), false, "no new resources, route or initial assignment");
});

test("registered independent Backlog handoff and execute-only keep large committed evidence readable after publication advances", async (t) => {
  const h = committedBacklogContinuation(t), { f } = h;
  const previous = h.commit("ticket-previous", { large: true });
  const legacy = { kind: "task-view", task: { id: h.taskId, path: `.backlog/${h.path}`, status: "In Progress", description: "historic snapshot sentinel" } };
  const initial = h.bind(legacy, previous.oid);
  f.deps.appendEntry("historic-native-row", { taskEvidence: legacy });
  const journal = f.ctx.sessionManager.getSessionFile();
  const oldHistory = readFileSync(journal, "utf8");
  const current = h.commit("ticket-current", { large: true });
  assertNativeContinuationExceedsSyncBuffer(h);
  const firstLocal = h.commit("ticket-local-only", { publish: false });
  // A mutable edit is neither the published checkpoint nor usable evidence.
  writeFileSync(join(h.storeDir, h.path), "mutable-file-do-not-read");
  const summary = { ...transitionSession(f), unknownSummary: { raw: ["原文", null] } };
  const state = { ...summary, isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false,
    unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null }, unknownState: [null, "終端"] };
  f.publisher.list = async () => [summary];
  f.publisher.getState = async () => state;
  const events = [], prompts = [];
  const originalWrite = f.ownership.write;
  f.ownership.write = (repo, record) => { events.push("factual-write"); originalWrite(repo, record); };
  f.publisher.deliverHandoff = async (_route, handoff, execute, onHandoffAdmitted) => {
    assert.equal(f.nativeEntries.length, 2);
    assert.deepEqual(f.record, initial, "legacy ownership stays intact until first admission");
    prompts.push(handoff);
    events.push("first-admission");
    await onHandoffAdmitted();
    assert.deepEqual(f.record.taskEvidence, current.evidence);
    events.push("sole-follow-up");
    prompts.push(execute);
  };
  let result = await h.run();
  assert.equal(result.isError, undefined, result.content[0].text);
  assert.deepEqual(events, ["first-admission", "factual-write", "sole-follow-up"]);
  const firstReference = result.details.observationReference;
  const firstObservation = readHandoffObservation(f, firstReference, prompts);
  assert.deepEqual(firstObservation.episodeSessionObservation, { session: summary, state });
  assert.deepEqual(firstObservation.providerTaskObservation.previousTaskEvidence, previous.evidence);
  assert.deepEqual(firstObservation.providerTaskObservation.currentTaskEvidence, current.evidence);
  assert.equal(firstObservation.providerTaskObservation.previousProviderRevision, previous.oid);
  assert.equal(firstObservation.providerTaskObservation.publishedProviderRevision, current.oid);
  assert.deepEqual(firstObservation.providerTaskObservation.localTaskEvidence, firstLocal.evidence);
  assert.equal(firstObservation.providerTaskObservation.selectedTaskStatus.status, 0);
  assert.equal(firstObservation.providerTaskObservation.selectedTaskStatus.stdout, ` M "${h.path}"\n`);
  assert.equal(f.record.providerRevision, current.oid);
  const firstVisible = [...prompts, JSON.stringify(result)];
  const afterFirst = readFileSync(journal, "utf8");
  assert.ok(afterFirst.startsWith(oldHistory), "legacy native journal bytes are unchanged");

  const latest = h.commit("ticket-latest", { large: true });
  assertNativeContinuationExceedsSyncBuffer(h);
  const latestLocal = h.commit("ticket-new-local-only", { publish: false });
  const executePrompts = [];
  unlinkSync(join(f.worktree, ".prime-claw/workflows/handoff.md"));
  f.publisher.deliverExecute = async (route, prompt) => {
    assert.equal(f.nativeEntries.length, 3);
    assert.deepEqual(f.record.taskEvidence, current.evidence, "no factual advance before execute admission");
    events.push("execute-only-admission");
    executePrompts.push(prompt);
    return { activeSessionId: route, execute: { outcome: "admitted" } };
  };
  result = await h.run("execute-only");
  assert.equal(result.isError, undefined, result.content[0].text);
  assert.equal(result.details.delivery.execute.outcome, "admitted");
  assert.equal(result.details.factualUpdate, "completed");
  assert.deepEqual(events, ["first-admission", "factual-write", "sole-follow-up", "execute-only-admission", "factual-write"]);
  const observation = readHandoffObservation(f, result.details.observationReference, executePrompts);
  assert.deepEqual(observation.providerTaskObservation.previousTaskEvidence, current.evidence);
  assert.deepEqual(observation.providerTaskObservation.currentTaskEvidence, latest.evidence);
  assert.equal(observation.providerTaskObservation.previousProviderRevision, current.oid);
  assert.equal(observation.providerTaskObservation.publishedProviderRevision, latest.oid);
  assert.deepEqual(observation.providerTaskObservation.localTaskEvidence, latestLocal.evidence);
  assert.equal(observation.providerTaskObservation.selectedTaskStatus.status, 0);
  assert.equal(observation.providerTaskObservation.selectedTaskStatus.stdout, "");
  assert.deepEqual(f.record.taskEvidence, latest.evidence);
  assert.equal(f.record.providerRevision, latest.oid);
  assert.deepEqual(readHandoffObservation(f, firstReference), firstObservation);
  for (const key of Object.keys(initial)) {
    if (!["head", "updatedAt", "providerRevision", "taskEvidence"].includes(key)) assert.deepEqual(f.record[key], initial[key], key);
  }
  for (const [evidence, expected] of [[firstObservation.providerTaskObservation.previousTaskEvidence, previous.bytes],
    [firstObservation.providerTaskObservation.currentTaskEvidence, current.bytes],
    [observation.providerTaskObservation.currentTaskEvidence, latest.bytes]]) {
    await assertCommittedContinuationBytes(h.selected, h.taskId, evidence, expected);
  }
  for (const [capture, from, to] of [[firstObservation, "previous", "current"], [observation, "current", "latest"]]) {
    const { previousTaskEvidence, currentTaskEvidence } = capture.providerTaskObservation;
    const diff = h.git("--no-pager", "--literal-pathspecs", "diff", "--no-color", "--no-ext-diff",
      "--unified=0", previousTaskEvidence.commit, currentTaskEvidence.commit, "--", currentTaskEvidence.path);
    assert.ok(diff.includes(`-ticket-${from}-late-終端🚀`));
    assert.ok(diff.includes(`+ticket-${to}-late-終端🚀`));
    assert.doesNotMatch(diff, /local-only|mutable-file-do-not-read/);
  }
  const afterExecute = readFileSync(journal, "utf8");
  assert.ok(afterExecute.startsWith(afterFirst));
  for (const output of [...firstVisible, ...executePrompts, JSON.stringify(result), JSON.stringify(f.record), afterExecute.slice(oldHistory.length)]) {
    assert.ok(Buffer.byteLength(output, "utf8") < 16_384, "new records, prompts and results stay bounded");
    assert.doesNotMatch(output, /ticket-(?:previous|current|latest|local-only|new-local-only)-(?:early|late)|historic snapshot sentinel|mutable-file-do-not-read/);
  }
  assert.equal(f.calls.some(([kind]) => ["fresh", "reopen", "orca-create", "local-create", "auto-run"].includes(kind)), false);
});

test("independent Backlog continuation stops before observation or delivery on unprovable committed evidence", async (t) => {
  for (const [label, mode, scenario, reason] of [
    ["no legacy commit", undefined, "missing", /commit unavailable/i],
    ["no legacy commit (execute-only)", "execute-only", "missing", /commit unavailable/i],
    ["wrong previous repository", "execute-only", "repository", /repository/i],
    ["wrong previous reference path", undefined, "path", /path/i],
    ["wrong ID at prior legacy commit", undefined, "prior-id", /task ID|canonical/i],
    ["wrong ID at published commit", "execute-only", "current-id", /task ID|canonical/i],
    ["missing path at published commit", undefined, "current-path", /blob|path/i],
  ]) await t.test(label, async (t) => {
    const privateMarker = "private-reader-stderr-原文";
    const verificationAttempts = [];
    const h = committedBacklogContinuation(t, { async verifyBacklogEvidence(...args) {
      verificationAttempts.push(args[1]);
      try { return await makeBacklogGitEvidence(...args); }
      catch (error) {
        if (mode !== "execute-only") throw error;
        throw Object.assign(new Error(`${privateMarker}${"x".repeat(96_000)}: ${error.message}`), {
          transport: { message: privateMarker },
        });
      }
    } }), { f } = h;
    const prior = h.commit("prior", scenario === "prior-id" ? { id: "PRIMECLAW-2" } : {});
    if (scenario === "current-path") { h.git("rm", "--", h.path); }
    const published = h.commit("published", scenario === "current-path" ? { at: "tasks/unrelated.md" } :
      scenario === "current-id" ? { id: "PRIMECLAW-2" } : {});
    // Both the worktree and any later local commit may have the exact task ID.
    // Neither may substitute for the prior or published reference.
    h.commit("local-only", { publish: false });
    const legacy = { task: { id: h.taskId, path: `.backlog/${h.path}`, status: "In Progress" } };
    const evidence = scenario === "repository" ? { ...prior.evidence, repository: { topology: "independent", identity: "0".repeat(64) } }
      : scenario === "path" ? { ...prior.evidence, path: h.path.split("/").at(-1) } : legacy;
    const previousOid = scenario === "missing" ? "0".repeat(40) : prior.oid;
    const initial = h.bind(evidence, previousOid);
    const journal = f.ctx.sessionManager.getSessionFile();
    const before = readFileSync(journal);
    const result = await h.run(mode);
    assert.equal(result.isError, true);
    if (mode === "execute-only") {
      const fetched = scenario === "current-id";
      const failure = { category: "verification-failed",
        checkpoint: fetched ? "fetched-published" : "previous", commit: fetched ? published.oid : previousOid };
      assert.deepEqual(result.details.backlogEvidenceFailure, failure);
      assert.ok(result.content[0].text.includes(JSON.stringify(failure)));
      assert.equal(result.details.stoppedAt, "provider preparation");
      assert.equal(result.details.executeOutcome, "not_attempted");
      assert.equal(result.details.factualUpdate, "not_attempted");
      assert.equal(result.details.delivery, undefined);
      assert.equal(result.details.observationReference, undefined);
      assert.equal(result.details.transport, undefined);
      assert.match(result.content[0].text, /Do not resend/);
      const visible = JSON.stringify(result);
      assert.ok(Buffer.byteLength(visible) < 2048);
      for (const value of [privateMarker, h.path, h.storeDir]) assert.equal(visible.includes(value), false);
      assert.deepEqual(verificationAttempts, fetched ? [previousOid, published.oid] : [previousOid]);
    } else {
      assert.match(result.content[0].text, reason);
      assert.equal(result.details.backlogEvidenceFailure, undefined);
    }
    assert.deepEqual(readFileSync(journal), before);
    assert.equal(f.nativeEntries.length, 0);
    assert.deepEqual(f.record, initial);
    assert.equal(f.calls.some(([kind]) => ["handoff", "execute", "ownership", "append", "fresh", "reopen", "orca-create", "local-create"].includes(kind)), false);
  });
});

test("task handoff stops before delivery and factual commit when native observation evidence is unavailable", async (t) => {
  const marker = "native-body-must-not-leak-原文";
  const body = `${marker}${"z".repeat(96_000)}`;
  for (const [name, mutate, pattern, overrides = {}] of [
    ["public append unavailable", (f) => { f.deps.appendEntry = undefined; }, /public append or supported local placement missing/],
    ["public append throws body-bearing error", (f) => { f.deps.appendEntry = () => { throw new Error(body); }; }, /public native append failed/],
    ["public append is visible but its disk row is deferred", (f) => {
      const append = f.deps.appendEntry;
      f.deps.appendEntry = (type, data) => {
        const prior = readFileSync(f.ctx.sessionManager.getSessionFile());
        append(type, data);
        writeFileSync(f.ctx.sessionManager.getSessionFile(), prior);
      };
    }, /exact native entry is not persisted/],
    ["persisted selected row has a different parent", (f) => {
      const append = f.deps.appendEntry;
      f.deps.appendEntry = (type, data) => {
        append(type, data);
        const file = f.ctx.sessionManager.getSessionFile(), lines = readFileSync(file, "utf8").trimEnd().split("\n");
        const row = JSON.parse(lines.at(-1)); row.parentId = "foreign-parent";
        lines[lines.length - 1] = JSON.stringify(row); writeFileSync(file, `${lines.join("\n")}\n`);
      };
    }, /exact native entry is not persisted/],
    ["persisted selected row has different data", (f) => {
      const append = f.deps.appendEntry;
      f.deps.appendEntry = (type, data) => {
        append(type, data);
        const file = f.ctx.sessionManager.getSessionFile(), lines = readFileSync(file, "utf8").trimEnd().split("\n");
        const row = JSON.parse(lines.at(-1)); row.data.providerTaskObservation.currentTaskEvidence.notes = "different-native-data";
        lines[lines.length - 1] = JSON.stringify(row); writeFileSync(file, `${lines.join("\n")}\n`);
      };
    }, /exact native entry is not persisted/],
    ["persisted exact entry ID is duplicated", (f) => {
      const append = f.deps.appendEntry;
      f.deps.appendEntry = (type, data) => {
        append(type, data);
        appendFileSync(f.ctx.sessionManager.getSessionFile(), `${JSON.stringify(f.ctx.sessionManager.getLeafEntry())}\n`);
      };
    }, /exact native entry is not persisted/],
    ["public leaf entry missing", (f) => { f.ctx.sessionManager.getLeafEntry = () => undefined; }, /public exact entry selection failed/],
    ["public entry lookup missing", (f) => { f.ctx.sessionManager.getEntry = () => undefined; }, /public exact entry selection failed/],
    ["owner header names another session", (f) => {
      writeFileSync(f.ctx.sessionManager.getSessionFile(), `${JSON.stringify({ type: "session", id: "foreign-owner", cwd: f.root })}\n`);
    }, /invoking native session header does not match/],
    ["owner journal parse error cannot leak raw evidence", (f) => {
      writeFileSync(f.ctx.sessionManager.getSessionFile(), `{${body}\n`);
    }, /native session journal is not readable/],
    ["Episode header names another durable session", (f) => {
      writeFileSync(f.record.episodeSessionFile, `${JSON.stringify({ type: "session", id: "foreign-episode", cwd: f.worktree })}\n`);
    }, /selected Episode journal identity does not match/],
    ["Episode header names another CWD", (f) => {
      writeFileSync(f.record.episodeSessionFile, `${JSON.stringify({ type: "session", id: "episode", cwd: f.root })}\n`);
    }, /selected Episode journal identity does not match/],
    ["Episode journal absent", (f) => { unlinkSync(f.record.episodeSessionFile); }, /native session journal is not readable/],
    ["recorded remote route", () => {}, /public append or supported local placement missing/, { routingEnvironmentId: "remote-env" }],
    ["current Orca setup is remote", (f) => {
      f.orca.listReadySetups = async () => [setup("setup-local", "remote-host", "remote-env")];
    }, /placement is no longer an approved local setup/, { engine: "orca" }],
    ["current Orca setup unavailable", (f) => { f.orca.listReadySetups = async () => []; }, /setup is no longer ready/, { engine: "orca" }],
  ]) await t.test(name, async () => {
    const f = harness({ list: (_count, session) => [session] });
    const initial = activeBeadsTaskRecord(f, {
      taskEvidence: { ...BEADS_TASK_EVIDENCE, notes: body },
      ...(overrides.engine === "orca" ? {
        projectSetupId: f.wt.projectSetupId, worktreeId: f.wt.id, worktreeIdentity: f.wt.identity,
        terminalHandle: "terminal",
      } : {}),
      ...overrides,
    });
    f.ownership.write(f.root, initial);
    f.calls.length = 0;
    mutate(f);
    let commits = 0;
    const current = { ...initial.taskEvidence, notes: `${body}current` };
    const advanced = parseEpisodeOwnership({ ...initial, providerRevision: "d".repeat(32),
      taskEvidence: current, head: f.git.head(f.worktree) });
    await assert.rejects(handoffTaskEpisode(BEADS_TASK_ID, "accepted focus", f.ctx, {
      ...f.deps, advanceBeadsEvidence: () => ({
        record: advanced, previousProviderRevision: initial.providerRevision,
        currentProviderRevision: advanced.providerRevision, previousTaskEvidence: initial.taskEvidence,
        currentTaskEvidence: current, commit() { commits += 1; f.ownership.write(f.root, advanced); return advanced; },
      }),
    }), (error) => {
      assert.match(error.message, pattern);
      assert.ok(Buffer.byteLength(error.message, "utf8") < 2048);
      assert.equal(error.message.includes(marker), false);
      return true;
    });
    assert.equal(commits, 0, "no factual admission callback on evidence failure");
    assert.deepEqual(f.record, initial);
    assert.equal(f.calls.some(([kind]) => ["handoff", "execute", "fresh", "reopen", "orca-create", "local-create"].includes(kind)), false);
    assert.ok(f.nativeEntries.length <= 1, "no retry, second capture, or copy fallback");
    assert.equal(JSON.stringify(f.calls).includes(marker), false);
  });
});

test("active Beads handoff resumes from a factual blocked observation when current native state is in progress", async () => {
  const f = harness({ list: (_count, session) => [session] });
  const previous = {
    ...BEADS_TASK_EVIDENCE,
    status: "blocked",
    notes: "Accepted blocker: wait for exact native dependency. Unblock when the dependency is published.",
  };
  const initial = activeBeadsTaskRecord(f, { taskEvidence: previous });
  f.ownership.write(f.root, initial);
  f.calls.length = 0;
  const currentProviderRevision = "b".repeat(32);
  const current = {
    ...previous,
    status: "in_progress",
    notes: `${previous.notes}
Cleared: exact native dependency is published.`,
  };
  f.git.head = (path) => path === f.worktree ? "b".repeat(40) : "main-head";
  const advanceBeadsEvidence = (input) => {
    assert.equal(input.previousTaskEvidence.status, "blocked");
    const advanced = parseEpisodeOwnership({
      ...f.record,
      providerRevision: currentProviderRevision,
      taskEvidence: current,
      head: input.episodeHead,
      updatedAt: "2026-10-20T09:00:00.000Z",
    });
    return {
      record: advanced,
      previousProviderRevision: input.previousProviderRevision,
      currentProviderRevision,
      previousTaskEvidence: input.previousTaskEvidence,
      currentTaskEvidence: current,
      commit() { f.ownership.write(f.root, advanced); return advanced; },
    };
  };

  const result = await handoffTaskEpisode(
    BEADS_TASK_ID, "resume after accepted unblock", f.ctx, { ...f.deps, advanceBeadsEvidence },
  );
  assert.equal(result.admitted, true);
  assert.equal(f.record.providerRevision, currentProviderRevision);
  assert.equal(f.record.taskEvidence.status, "in_progress");
  assert.equal(f.record.worktree, initial.worktree);
  assert.equal(f.record.episodeId, initial.episodeId);
  assert.equal(f.calls.filter((call) => call[0] === "handoff").length, 1);
});

test("active Beads handoff commits factual observations only after the first canonical message is admitted", async (t) => {
  const scenario = (options) => {
    const f = harness({ list: (_count, session) => [session], ...options });
    const initial = activeBeadsTaskRecord(f);
    f.ownership.write(f.root, initial);
    f.calls.length = 0;
    const currentHead = "b".repeat(40);
    const currentProviderRevision = "b".repeat(32);
    const current = { ...BEADS_TASK_EVIDENCE, notes: "outside factual change marker admission-sequence" };
    f.git.head = (path) => path === f.worktree ? currentHead : "main-head";
    const advanceBeadsEvidence = (input) => {
      const advanced = parseEpisodeOwnership({
        ...f.record,
        providerRevision: currentProviderRevision,
        taskEvidence: current,
        head: input.episodeHead,
        updatedAt: "2026-10-20T09:00:00.000Z",
      });
      return {
        record: advanced,
        previousProviderRevision: input.previousProviderRevision,
        currentProviderRevision,
        previousTaskEvidence: input.previousTaskEvidence,
        currentTaskEvidence: current,
        commit() { f.ownership.write(f.root, advanced); return advanced; },
      };
    };
    return { f, initial, current, advanceBeadsEvidence };
  };

  await t.test("definite first-send rejection preserves the prior observation", async () => {
    const { f, initial, advanceBeadsEvidence } = scenario({
      handoffBeforeAdmissionError: new Error("first handoff rejected"),
    });
    await assert.rejects(handoffTaskEpisode(BEADS_TASK_ID, "continue", f.ctx, {
      ...f.deps, advanceBeadsEvidence,
    }), /first handoff rejected/);
    assert.deepEqual(f.record, initial);
    assert.equal(f.calls.some((call) => call[0] === "handoff"), false);
  });

  await t.test("follow-up rejection retains the current observation after exact handoff delivery", async () => {
    const { f, current, advanceBeadsEvidence } = scenario({
      handoffAfterAdmissionError: new Error("execute follow-up rejected"),
    });
    await assert.rejects(handoffTaskEpisode(BEADS_TASK_ID, "continue", f.ctx, {
      ...f.deps, advanceBeadsEvidence,
    }), /execute follow-up rejected/);
    assert.deepEqual(f.record.taskEvidence, current);
    const deliveries = f.calls.filter((call) => call[0] === "handoff");
    assert.equal(deliveries.length, 1);
    const reference = handoffReferenceFromPrompt(deliveries[0][1]);
    const observation = readHandoffObservation(f, reference, deliveries[0].slice(1));
    assert.deepEqual(observation.providerTaskObservation.previousTaskEvidence, BEADS_TASK_EVIDENCE);
    assert.deepEqual(observation.providerTaskObservation.currentTaskEvidence, current);
    assert.equal(f.nativeEntries.length, 1);
  });
});

test("active Beads handoff preserves foreign targeting and actual native failure without policy preflight", async (t) => {
  await t.test("foreign owner", async () => {
    const f = harness({ list: (_count, session) => [session] });
    f.ownership.write(f.root, activeBeadsTaskRecord(f));
    f.ctx.sessionManager.getSessionId = () => "foreign-owner";
    let advances = 0;
    await assert.rejects(handoffTaskEpisode(BEADS_TASK_ID, "continue", f.ctx, {
      ...f.deps, advanceBeadsEvidence() { advances += 1; throw new Error("must not run"); },
    }), /No durable task-native Episode ownership/);
    assert.equal(advances, 0);
    assert.equal(f.calls.some((call) => call[0] === "handoff"), false);
  });
  await t.test("native first-message refusal is reported once without observation commit", async () => {
    const f = harness({
      list: (_count, session) => [{ ...session, isSessionActive: true }],
      handoffBeforeAdmissionError: new Error("native handoff delivery rejected: busy"),
    });
    const initial = activeBeadsTaskRecord(f, { taskEvidence: { ...BEADS_TASK_EVIDENCE, design: "TBD" } });
    f.ownership.write(f.root, initial);
    f.git.head = () => initial.head;
    let commits = 0;
    await assert.rejects(handoffTaskEpisode(BEADS_TASK_ID, "continue", f.ctx, {
      ...f.deps, advanceBeadsEvidence(input) { return {
        record: initial, previousProviderRevision: input.previousProviderRevision,
        currentProviderRevision: initial.providerRevision,
        previousTaskEvidence: initial.taskEvidence, currentTaskEvidence: initial.taskEvidence,
        commit() { commits += 1; return initial; },
      }; },
    }), /native handoff delivery rejected: busy/);
    assert.equal(commits, 0);
    assert.deepEqual(f.record, initial);
  });
  await t.test("actual native observation failure", async () => {
    const f = harness({ list: (_count, session) => [session] });
    f.ownership.write(f.root, activeBeadsTaskRecord(f));
    let advances = 0;
    await assert.rejects(handoffTaskEpisode(BEADS_TASK_ID, "continue", f.ctx, {
      ...f.deps,
      advanceBeadsEvidence() {
        advances += 1;
        throw new Error("native task read failed: database unavailable");
      },
    }), /native task read failed: database unavailable/);
    assert.equal(advances, 1);
    assert.equal(f.calls.some((call) => call[0] === "handoff"), false);
  });
});

test("blocked workflow authority routes owner Conversation to task mode and never falls back from version 2", () => {
  const f = harness();
  f.ownership.write(f.root, activeTaskRecord(f));
  assert.deepEqual(
    resolveBlockedWorkflowAuthority(undefined, f.ctx, f.deps),
    {
      mode: "task",
      provider: "backlog",
      taskId: "PRIMECLAW-10.38",
      taskPath: "backlog/tasks/primeclaw-10.38.md",
      projectRoot: f.root,
    },
  );
  assert.equal(resolveBlockedWorkflowAuthority("PRIMECLAW-10.38", f.ctx, f.deps).mode, "task");
  assert.throws(
    () => resolveBlockedWorkflowAuthority("OTHER-1", f.ctx, f.deps),
    /does not match the exact owned provider task/,
  );
  f.ownership.write(f.root, activeTaskRecord(f, {
    ownerSessionId: "foreign", taskId: "PRIMECLAW-10.39", taskPath: "backlog/tasks/primeclaw-10.39.md",
    operationId: "foreign-operation", worktree: join(f.root, "foreign-worktree"), branch: "foreign-branch",
    episodeId: "foreign-episode", episodeSessionFile: join(f.root, "foreign.jsonl"), episodeActiveSessionId: "foreign-route",
  }));
  const foreign = {
    ...f.ctx,
    sessionManager: { ...f.ctx.sessionManager, getSessionId: () => "foreign" },
  };
  assert.deepEqual(resolveBlockedWorkflowAuthority(undefined, foreign, f.deps), {
    mode: "task", provider: "backlog", taskId: "PRIMECLAW-10.39", taskPath: "backlog/tasks/primeclaw-10.39.md", projectRoot: f.root,
  });

  f.ownership.write(f.root, activeBeadsTaskRecord(f));
  assert.deepEqual(resolveBlockedWorkflowAuthority(BEADS_TASK_ID, f.ctx, f.deps), {
    mode: "task", provider: "beads", taskId: BEADS_TASK_ID, projectRoot: f.root,
    providerRevision: BEADS_REVISION, taskEvidence: BEADS_TASK_EVIDENCE,
  });
  assert.throws(
    () => resolveBlockedWorkflowAuthority("OTHER-1", f.ctx, f.deps),
    /does not match the exact owned provider task/,
  );
  const foreignBeads = {
    ...f.ctx,
    sessionManager: { ...f.ctx.sessionManager, getSessionId: () => "foreign" },
  };
  assert.throws(
    () => resolveBlockedWorkflowAuthority(BEADS_TASK_ID, foreignBeads, f.deps),
    /does not match the exact owned provider task/,
  );
  const episode = { ...f.ctx, cwd: f.worktree };
  assert.throws(
    () => resolveBlockedWorkflowAuthority(BEADS_TASK_ID, episode, f.deps),
    /repository root/,
  );

  const noTaskOwnership = harness();
  assert.equal(resolveBlockedWorkflowAuthority(undefined, noTaskOwnership.ctx, noTaskOwnership.deps).mode, "folder");
  assert.throws(
    () => resolveBlockedWorkflowAuthority("PRIMECLAW-10.38", noTaskOwnership.ctx, noTaskOwnership.deps),
    /requires active version-2 Episode ownership/,
  );
  const legacyOwnership = harness();
  legacyOwnership.ownership.write(legacyOwnership.root, parseEpisodeOwnership({
    version:1,status:"active",operationId:"legacy",engine:"local",ownerSessionId:"owner",
    sourceLocation:LOCATION,slug:"alpha",baseRef:"base",bundleDigest:"0".repeat(64),
    createdAt:"x",updatedAt:"x",worktree:legacyOwnership.worktree,branch:legacyOwnership.wt.branch,head:"head",
    episodeId:"legacy-episode",episodeSessionFile:join(legacyOwnership.root,"legacy.jsonl"),episodeActiveSessionId:"legacy-route",
  }));
  assert.equal(resolveBlockedWorkflowAuthority("not a canonical task id", legacyOwnership.ctx, legacyOwnership.deps).mode,"folder");

  const provisioning = harness({ record: taskReservation() });
  assert.throws(
    () => resolveBlockedWorkflowAuthority(undefined, provisioning.ctx, provisioning.deps),
    /requires active ownership; found provisioning/,
  );
});

test("task-native blocked selection preserves exact bindings without branch-label or depth policy", () => {
  for (const provider of ["backlog", "beads"]) {
    const f = harness();
    const record = provider === "beads"
      ? activeBeadsTaskRecord(f, { integrationBranch: "selected-review-base" })
      : activeTaskRecord(f, { integrationBranch: "selected-review-base" });
    f.ownership.write(f.root, record);
    const before = JSON.stringify(f.record);
    const calls = structuredClone(f.calls);
    execFileSync("git", ["switch", "-q", "-c", "selected-review-base"], { cwd: f.root });
    f.git.branch = () => "selected-review-base";
    f.ctx.sessionManager.getHeader = () => ({ rlmDepth: 3 });
    const result = resolveBlockedWorkflowAuthority(record.taskId, f.ctx, f.deps);
    assert.equal(result.provider, provider);
    assert.equal(result.taskId, record.taskId);
    assert.equal(result.projectRoot, f.root);
    if (provider === "beads") assert.deepEqual(result.taskEvidence, record.taskEvidence);
    else assert.equal(result.taskPath, record.taskPath);
    assert.equal(JSON.stringify(f.record), before);
    assert.deepEqual(f.calls, calls);
    assert.throws(() => resolveBlockedWorkflowAuthority("OTHER-1", f.ctx, f.deps), /exact owned provider task/);
    assert.throws(() => resolveBlockedWorkflowAuthority(record.taskId, {
      ...f.ctx, sessionManager: { ...f.ctx.sessionManager, getSessionId: () => "unbound-owner" },
    }, f.deps), /requires active version-2 Episode ownership/);
    assert.equal(JSON.stringify(f.record), before);
  }
});

test("task-native blocked authority uses the owned integration branch and refuses a switch without changing ownership", () => {
  for (const provider of ["backlog", "beads"]) {
    const f = harness();
    bindTaskIntegrationBranch(f);
    const record = provider === "beads"
      ? activeBeadsTaskRecord(f, { integrationBranch: TASK_INTEGRATION_BRANCH })
      : activeTaskRecord(f, { integrationBranch: TASK_INTEGRATION_BRANCH });
    f.ownership.write(f.root, record);
    assert.equal(resolveBlockedWorkflowAuthority(record.taskId, f.ctx, f.deps).mode, "task");
    assert.deepEqual(f.record, record);
    f.calls.length = 0;
    bindTaskIntegrationBranch(f, "main");
    assert.throws(() => resolveBlockedWorkflowAuthority(record.taskId, f.ctx, f.deps), /integration branch|integration target/);
    assert.deepEqual(f.record, record);
    assert.equal(f.calls.length, 0);
  }
});

test("cleanup Git adapter resolves the current root without a primary-cleanliness policy", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-cleanup-main-")));
  try {
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: root });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: root });
    writeFileSync(join(root, "tracked.txt"), "clean\n");
    execFileSync("git", ["add", "tracked.txt"], { cwd: root });
    execFileSync("git", ["commit", "-q", "-m", "base"], { cwd: root });
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    writeEpisodeOwnership(root, {
      version: 2, status: "active", operationId: "op", engine: "local", ownerSessionId: "owner",
      taskId: "PRIMECLAW-10.38", taskPath: "backlog/tasks/primeclaw-10.38.md", baseRef: head,
      createdAt: "2026-10-18T00:00:00.000Z", updatedAt: "2026-10-18T00:00:00.000Z",
      worktree: join(root, "episode"), branch: "episode", head, episodeId: "episode",
      episodeSessionFile: join(root, "episode.jsonl"), episodeActiveSessionId: "route",
    });
    mkdirSync(join(root, ".ralph", "plans", "archive", "replace-beads"), { recursive: true });
    writeFileSync(join(root, ".ralph", "plans", "archive", "replace-beads", "SPECIFICATION.md"), "protected spec\n");
    writeFileSync(join(root, ".ralph", "plans", "archive", "replace-beads", "EXECUTION_PLAN.md"), "protected plan\n");
    const guard = new CliTaskEpisodeCleanupGit();
    assert.equal(guard.repositoryRoot(root), root);
    assert.equal(guard.assertCleanWorktree, undefined);

    writeFileSync(join(root, "tracked.txt"), "dirty\n");
    assert.equal(guard.repositoryRoot(root), root);
    execFileSync("git", ["checkout", "--", "tracked.txt"], { cwd: root });
    writeFileSync(join(root, "tracked.txt"), "staged\n");
    execFileSync("git", ["add", "tracked.txt"], { cwd: root });
    const index = execFileSync("git", ["ls-files", "--stage"], { cwd: root, encoding: "utf8" });
    execFileSync("git", ["branch", "-m", "terminal-topic"], { cwd: root });
    assert.equal(guard.repositoryRoot(root), root);
    assert.equal(execFileSync("git", ["ls-files", "--stage"], { cwd: root, encoding: "utf8" }), index);
    assert.equal(readFileSync(join(root, "tracked.txt"), "utf8"), "staged\n");
    assert.equal(readFileSync(join(root, ".ralph", "plans", "archive", "replace-beads", "SPECIFICATION.md"), "utf8"), "protected spec\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function cleanupHarness(outcome = "merged", options = {}) {
  const f = harness({ list: (_count, session) => [session] });
  const episodeHead = "b".repeat(40);
  const integrationHead = "c".repeat(40);
  const record = activeTaskRecord(f, options.record ?? {});
  const foreign = activeTaskRecord(f, {
    ownerSessionId: "foreign-owner", taskId: "PRIMECLAW-10.39", taskPath: "backlog/tasks/primeclaw-10.39.md",
    operationId: "foreign-operation", worktree: join(f.root, "foreign-worktree"), branch: "foreign-branch",
    episodeId: "foreign-episode", episodeSessionFile: join(f.root, "foreign.jsonl"), episodeActiveSessionId: "foreign-route",
  });
  const records = new Map([[record.ownerSessionId, record], [foreign.ownerSessionId, foreign]]);
  const calls = [];
  const state = {
    runtime: { cwd: f.worktree, idle: !options.busy },
    worktree: { path: f.worktree, branch: f.wt.branch, head: episodeHead, clean: !options.dirtyEpisode },
    branch: { name: f.wt.branch, head: episodeHead },
  };
  if (options.upstream || options.unpushedEpisode) state.upstream = { remote: "delivery", ref: "refs/heads/published-episode", head: options.unpushedEpisode ? "d".repeat(40) : episodeHead };
  for (const resource of options.absent ?? []) delete state[resource];
  const ownership = {
    read(_root, ownerSessionId) { return structuredClone(records.get(ownerSessionId) ?? null); },
    removeTask(_root, expected) {
      assert.deepEqual(records.get(expected.ownerSessionId), expected, "ownership changed during cleanup");
      assert.deepEqual(state, {}, "owner removal requires every resource absent");
      records.delete(expected.ownerSessionId); calls.push(["remove-owner"]);
    },
  };
  const cleanupGit = {
    repositoryRoot: () => f.root,
    branch: () => options.currentBranch ?? record.integrationBranch ?? "main",
    head: () => integrationHead,
    upstreamHead: () => options.unpushed ? "d".repeat(40) : integrationHead,
    assertCleanWorktree() { calls.push(["clean"]); if (options.dirty) throw new Error("dirty main"); },
    isAncestor(_repo, ancestor, descendant) {
      calls.push(["ancestor", ancestor, descendant]);
      if (ancestor === TASK_BASE && descendant === episodeHead) return !options.foreignBase;
      if (ancestor === episodeHead && descendant === integrationHead) return outcome === "merged" && !options.unmerged;
      return false;
    },
    pathTrackedAtRef(_repo, ref, path) {
      assert.equal(ref, integrationHead);
      if (outcome !== "abandoned" || options.notArchived) return path === "backlog/tasks/primeclaw-10.38.md";
      return path === "backlog/archive/tasks/primeclaw-10.38.md";
    },
  };
  const cleanup = {
    async inspect() { calls.push(["inspect"]); return structuredClone(state); },
    async removeRuntime() { calls.push(["remove-runtime"]); delete state.runtime; },
    async removeUpstream() { calls.push(["remove-upstream"]); delete state.upstream; },
    async removeWorktree() { calls.push(["remove-worktree"]); assert.equal(state.upstream, undefined, "upstream must be absent before provider worktree removal"); delete state.worktree; },
    async removeBranch() { calls.push(["remove-branch"]); delete state.branch; },
  };
  const taskResolver = (cwd) => taskSelection(f, { projectRoot: cwd, status: options.taskStatus ?? "Done" });
  return {
    f, episodeHead, integrationHead, calls, ownership, cleanupGit, cleanup, taskResolver, state, records,
    get record() { return records.get("owner"); },
    get foreignRecord() { return records.get("foreign-owner"); },
    deps: { ownership, cleanupGit, cleanup, taskResolver },
  };
}

function beadsCleanupHarness(outcome = "merged", options = {}) {
  const f = harness({ list: (_count, session) => [session] });
  const episodeHead = "b".repeat(40);
  const integrationHead = "c".repeat(40);
  const providerRevision = "c".repeat(32);
  const record = activeBeadsTaskRecord(f, { head: "9".repeat(40), ...(options.record ?? {}) });
  const records = new Map([[record.ownerSessionId, record]]);
  const calls = [];
  const state = {
    runtime: { cwd: f.worktree, idle: !options.busy },
    worktree: { path: f.worktree, branch: f.wt.branch, head: options.wrongHead ? "d".repeat(40) : episodeHead, clean: !options.dirtyEpisode },
    branch: { name: f.wt.branch, head: episodeHead },
  };
  if (options.upstream || options.remoteEpisodeHead) state.upstream = {
    remote: "delivery", ref: "refs/heads/published-beads-episode", head: options.remoteEpisodeHead ?? episodeHead,
  };
  for (const resource of options.absent ?? []) delete state[resource];
  const ownership = {
    read(_root, ownerSessionId) { return structuredClone(records.get(ownerSessionId) ?? null); },
    removeTask(_root, expected) {
      assert.deepEqual(records.get(expected.ownerSessionId), expected, "ownership changed during cleanup");
      assert.deepEqual(state, {}, "owner removal requires every resource absent");
      records.delete(expected.ownerSessionId); calls.push(["remove-owner"]);
    },
  };
  const cleanupGit = {
    repositoryRoot: () => f.root,
    branch: () => options.currentBranch ?? record.integrationBranch ?? "main",
    head: () => integrationHead,
    upstreamHead: () => options.unpushedMain ? "d".repeat(40) : integrationHead,
    directRemoteHead(_repo, branch) {
      calls.push(["direct-remote", branch]);
      if (branch === (record.integrationBranch ?? "main")) return options.remoteMainHead ?? integrationHead;
      return options.remoteEpisodeHead ?? episodeHead;
    },
    assertCleanWorktree() { calls.push(["clean"]); if (options.dirty) throw new Error("dirty main"); },
    isAncestor(_repo, ancestor, descendant) {
      calls.push(["ancestor", ancestor, descendant]);
      if (ancestor === TASK_BASE && descendant === record.head) return true;
      if (ancestor === TASK_BASE && descendant === episodeHead) return true;
      if (ancestor === record.head && descendant === episodeHead) return !options.unsafeAncestry;
      if (ancestor === episodeHead && descendant === integrationHead) return outcome === "merged";
      return false;
    },
    pathTrackedAtRef() { throw new Error("Beads cleanup must not inspect a task path"); },
  };
  const cleanup = {
    async inspect() { calls.push(["inspect"]); return structuredClone(state); },
    async removeRuntime() { calls.push(["remove-runtime"]); delete state.runtime; },
    async removeUpstream() { calls.push(["remove-upstream"]); delete state.upstream; },
    async removeWorktree() { calls.push(["remove-worktree"]); assert.equal(state.upstream, undefined); delete state.worktree; },
    async removeBranch() { calls.push(["remove-branch"]); delete state.branch; },
  };
  const transportEvidence = {
    provider: "beads", projectRoot: f.root, storeDir: join(f.root, ".beads"), bdVersion: "1.3.1",
    doltVersion: "2.5.0", serverAuthority: "operator-managed", serverHost: "127.0.0.1", serverPort: 3307,
    database: "fixture", branch: "main", revision: providerRevision, remoteName: "origin",
    remoteUrl: "/fixture/remote", publicationRef: "refs/dolt/data", publicationHead: "e".repeat(40),
    publishedRevision: providerRevision,
  };
  let transportReads = 0;
  const beadsTransport = () => {
    transportReads += 1;
    if (options.providerBlocked) return { status: "blocked", code: "publication-authority", detail: "unpublished", remediation: "publish" };
    if (options.providerDrift && transportReads === 2) {
      return { status: "ready", evidence: { ...transportEvidence, revision: "d".repeat(32), publishedRevision: "d".repeat(32), publicationHead: "f".repeat(40) } };
    }
    return { status: "ready", evidence: transportEvidence };
  };
  const abandonReason = `Prime Claw abandonment: task ${BEADS_TASK_ID}; pushed Episode head ${episodeHead}; code was not merged.`;
  const nativeView = {
    ...BEADS_TASK_EVIDENCE,
    status: outcome === "merged" ? "done" : "closed",
    ...(outcome === "abandoned" ? {
      closed_at: "2026-10-26T19:00:08Z",
      close_reason: options.wrongReason ? "Abandoned without exact authority evidence" : abandonReason,
    } : {}),
    comments: [{ id: 7, text: "retained provider history", author: "fixture" }],
  };
  const beadsTaskReader = () => ({
    provider: "beads", taskId: BEADS_TASK_ID, title: nativeView.title,
    nativeStatus: options.wrongNativeStatus ?? nativeView.status, projectRoot: f.root, nativeView,
  });
  const beadsRevisionIsAncestor = () => !options.providerRewrite;
  mkdirSync(join(f.root, ".beads"), { recursive: true });
  const sentinel = join(f.root, ".beads", "shared-store-sentinel");
  writeFileSync(sentinel, "preserve shared provider state\n");
  return {
    f, episodeHead, integrationHead, calls, ownership, cleanupGit, cleanup, beadsTransport, beadsTaskReader,
    beadsRevisionIsAncestor, sentinel, state, records,
    get record() { return records.get("owner"); },
    deps: {
      ownership, cleanupGit, cleanup, beadsTransport, beadsTaskReader, beadsRevisionIsAncestor,
      taskResolver: () => { throw new Error("Beads cleanup must not use Backlog task resolution"); },
    },
  };
}

test("cleanup-only task finalization removes exact resources then deletes only the unchanged owner", async () => {
  const h = cleanupHarness("merged");
  const foreignBefore = structuredClone(h.foreignRecord);
  const result = await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps);
  assert.deepEqual({ ...result, providerTaskObservation: undefined }, {
    providerTaskObservation: undefined, verified: true, outcome: "merged", taskId: "PRIMECLAW-10.38", episodeHead: h.episodeHead,
    resourcesRemoved: true, ownershipRemoved: true, branchDispositions: { local: "absent", upstream: "absent" },
  });
  assert.equal(h.record, undefined);
  assert.deepEqual(h.foreignRecord, foreignBefore);
  assert.deepEqual(h.calls.filter((call) => call[0].startsWith("remove-")), [
    ["remove-runtime"], ["remove-worktree"], ["remove-branch"], ["remove-owner"],
  ]);
});

test("independent Backlog merged cleanup verifies published terminal evidence and removes nested history first", async () => {
  const taskPath = "backlog/tasks/primeclaw-10.38.md";
  const h = cleanupHarness("merged", { record: {
    provider: "backlog", providerRevision: "e".repeat(40), integrationBranch: TASK_INTEGRATION_BRANCH,
    taskEvidence: { task: { id: "PRIMECLAW-10.38", path: taskPath, status: "In Progress", title: "Task-native lifecycle" } },
  } });
  const publishedHead = "f".repeat(40);
  h.deps.observeTaskHistory = () => ({ status: "ready", storeDir: join(h.f.root, "backlog"), head: publishedHead });
  h.deps.inspectTaskHistory = (input) => {
    assert.equal(input.expectedRevision, undefined);
    assert.equal(h.calls.some((call) => call[0].startsWith("remove-")), false);
    return { status: "ready", storeDir: join(h.f.worktree, "backlog"), present: true };
  };
  h.deps.cleanupTaskHistory = () => { h.calls.push(["remove-task-history"]); return { status: "cleaned", storeDir: join(h.f.worktree, "backlog") }; };
  const result = await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps);
  assert.equal(result.ownershipRemoved, true);
  assert.equal(h.record, undefined);
  assert.equal(h.cleanupGit.branch(h.f.root), TASK_INTEGRATION_BRANCH);
  assert.equal(h.calls.some(([kind]) => ["ancestor", "direct-remote"].includes(kind)), false);
  assert.equal(h.calls.some(([kind, , descendant]) => kind === "ancestor" && descendant === publishedHead), false, "provider task revision is not code ancestry");
  assert.ok(h.calls.findIndex((call) => call[0] === "remove-task-history") < h.calls.findIndex((call) => call[0] === "remove-runtime"));
});

test("independent Backlog cleanup retains uncommitted bytes or foreign nested identity before parent-resource removal", async (t) => {
  for (const scenario of [
    { name: "dirty", code: "uncommitted-task-content", detail: "nested task checkout has uncommitted task content" },
    { name: "foreign", code: "identity-mismatch", detail: "nested task checkout belongs to a different remote" },
  ]) await t.test(scenario.name, async () => {
    const taskPath = "backlog/tasks/primeclaw-10.38.md";
    const h = cleanupHarness("merged", { record: {
      provider: "backlog",
      providerRevision: "e".repeat(40),
      taskEvidence: { task: { id: "PRIMECLAW-10.38", path: taskPath, status: "In Progress", title: "Task-native lifecycle" } },
    } });
    let cleanupCalls = 0;
    h.deps.observeTaskHistory = () => ({ status: "ready", storeDir: join(h.f.root, "backlog"), head: "f".repeat(40) });
    h.deps.inspectTaskHistory = (input) => {
      assert.equal(input.expectedRevision, undefined);
      return { status: "refused", code: scenario.code, detail: scenario.detail, remediation: "preserve and inspect the exact nested checkout" };
    };
    h.deps.cleanupTaskHistory = () => { cleanupCalls += 1; throw new Error("must not clean refused history"); };
    await assert.rejects(
      finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps),
      new RegExp(`${scenario.code}.*${scenario.detail}`),
    );
    assert.equal(cleanupCalls, 0);
    assert.equal(h.calls.some((call) => call[0].startsWith("remove-")), false);
    assert.equal(h.record.status, "active");
  });
});

test("independent Backlog cleanup returns unpublished primary facts without approving them", async () => {
  const taskPath = "backlog/tasks/primeclaw-10.38.md";
  const h = cleanupHarness("merged", { taskStatus: "Blocked", dirty: true, unpushed: true, foreignBase: true, record: {
    provider: "backlog", providerRevision: "e".repeat(40),
    taskEvidence: { task: { id: "PRIMECLAW-10.38", path: taskPath, status: "In Progress", title: "Task-native lifecycle" } },
  } });
  const observation = { status: "blocked", code: "local-ahead", detail: "native history not published", commands: [{ stdout: "raw", stderr: "warning", status: 0 }] };
  h.deps.observeTaskHistory = () => observation;
  h.deps.inspectTaskHistory = () => ({ status: "ready", storeDir: join(h.f.worktree, "backlog"), present: false });
  h.deps.cleanupTaskHistory = () => ({ status: "cleaned", storeDir: join(h.f.worktree, "backlog") });
  const result = await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps);
  assert.deepEqual(result.providerTaskObservation.history, observation);
  assert.deepEqual(result.providerTaskObservation.active, { availability: "unavailable" });
  assert.equal("archived" in result.providerTaskObservation, false);
  assert.equal(h.record, undefined);
  assert.equal(h.calls.some(([kind]) => kind === "clean"), false);
});

test("cleanup finalization treats the actual upstream as an independent exact resource", async (t) => {
  for (const localPresent of [true, false]) await t.test(`local branch present: ${localPresent}`, async () => {
    const h = cleanupHarness("merged", { upstream: true, absent: localPresent ? [] : ["branch"] });
    await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps);
    assert.equal(h.record, undefined);
    assert.deepEqual(h.calls.filter(([kind]) => kind.startsWith("remove-")), [
      ["remove-upstream"], ["remove-runtime"], ["remove-worktree"], ...(localPresent ? [["remove-branch"]] : []), ["remove-owner"],
    ]);
  });
  await t.test("remote mismatch blocks before any destructive mutation", async () => {
    const h = cleanupHarness("merged", { upstream: true });
    const original = structuredClone(h.record);
    h.state.upstream.head = "d".repeat(40);
    await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), /upstream.*(?:exact|head)|(?:exact|head).*upstream/i);
    assert.deepEqual(h.record, original);
    assert.equal(h.calls.some(([kind]) => kind.startsWith("remove-")), false);
  });
  await t.test("remote must be absent before ownership removal", async () => {
    const h = cleanupHarness("merged", { upstream: true });
    const original = structuredClone(h.record);
    h.cleanup.removeUpstream = async () => { h.calls.push(["remove-upstream"]); };
    await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), /upstream removal was not verified exactly/);
    assert.deepEqual(h.record, original);
    assert.ok(h.state.upstream);
    assert.equal(h.calls.some(([kind]) => kind === "remove-owner"), false);
  });
});

test("cleanup-only finalization deletes its registry entry through the production ownership store", async () => {
  const h = cleanupHarness();
  writeEpisodeOwnership(h.f.root, h.record);
  writeEpisodeOwnership(h.f.root, h.foreignRecord);
  const path = join(h.f.root, ".prime-claw", "ownership.json");
  const foreign = JSON.parse(readFileSync(path, "utf8")).owners["foreign-owner"];
  await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, { ...h.deps, ownership: undefined });
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).owners, { "foreign-owner": foreign });
});

test("independent Backlog cleanup accepts an absent worktree without inspecting or recreating nested history", async () => {
  const taskPath = "backlog/tasks/primeclaw-10.38.md";
  const h = cleanupHarness("merged", { absent: ["worktree"], record: {
    provider: "backlog", providerRevision: "e".repeat(40),
    taskEvidence: { task: { id: "PRIMECLAW-10.38", path: taskPath, status: "In Progress" } },
  } });
  h.deps.observeTaskHistory = () => ({ status: "ready", storeDir: join(h.f.root, "backlog"), head: "f".repeat(40) });
  h.deps.inspectTaskHistory = () => { throw new Error("absent worktree must not be prepared or inspected"); };
  h.deps.cleanupTaskHistory = () => { throw new Error("absent worktree has no nested history to remove"); };
  await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps);
  assert.equal(h.record, undefined);
  assert.deepEqual(h.calls.filter(([kind]) => kind.startsWith("remove-")), [["remove-runtime"], ["remove-branch"], ["remove-owner"]]);
});

test("task cleanup refuses a different owner branch without touching either provider or any Episode resources", async () => {
  for (const provider of ["backlog", "beads"]) {
    const options = { currentBranch: "main", upstream: true, record: { integrationBranch: TASK_INTEGRATION_BRANCH } };
    const h = provider === "beads" ? beadsCleanupHarness("merged", options) : cleanupHarness("merged", options);
    const record = structuredClone(h.record), resources = structuredClone(h.state);
    await assert.rejects(
      finalizeTaskEpisodeCleanup(h.record.taskId, h.episodeHead, "merged", h.f.ctx, h.deps),
      /integration branch|integration target/,
    );
    assert.deepEqual(h.record, record);
    assert.deepEqual(h.state, resources);
    assert.equal(h.calls.length, 0);
  }
});

test("non-main terminal cleanup keeps code publication and outcome judgment in editable policy", async () => {
  const scenarios = [
    { provider: "backlog", outcome: "merged", options: { unpushed: true }, pattern: /pushed integration branch/ },
    { provider: "backlog", outcome: "merged", options: { unmerged: true }, pattern: /exact Episode candidate in integration branch history/ },
    { provider: "beads", outcome: "merged", options: { remoteMainHead: "d".repeat(40) }, pattern: /local\/upstream\/direct-remote integration branch/ },
    { provider: "beads", outcome: "abandoned", options: {}, pattern: /abandoned Episode code in integration branch history/ },
  ];
  for (const scenario of scenarios) {
    const options = { ...scenario.options, record: { integrationBranch: TASK_INTEGRATION_BRANCH } };
    const h = scenario.provider === "beads" ? beadsCleanupHarness(scenario.outcome, options) : cleanupHarness(scenario.outcome, options);
    if (scenario.outcome === "abandoned") {
      const isAncestor = h.cleanupGit.isAncestor;
      h.cleanupGit.isAncestor = (repo, ancestor, descendant) => ancestor === h.episodeHead && descendant === h.integrationHead
        ? true : isAncestor(repo, ancestor, descendant);
    }
    const record = structuredClone(h.record);
    const result = await finalizeTaskEpisodeCleanup(record.taskId, h.episodeHead, scenario.outcome, h.f.ctx, h.deps);
    assert.equal(result.ownershipRemoved, true);
    assert.equal(typeof result.providerTaskObservation.code.branch.stdout, "string");
    assert.equal(h.cleanupGit.branch(h.f.root), TASK_INTEGRATION_BRANCH);
    assert.equal(h.calls.some(([kind]) => ["clean", "ancestor", "direct-remote"].includes(kind)), false);
    assert.equal(h.record, undefined);
  }
});

test("cleanup-only task finalization supports abandonment without an inactive replay record", async () => {
  const h = cleanupHarness("abandoned");
  await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "abandoned", h.f.ctx, h.deps);
  const beforeReplay = structuredClone(h.calls);
  await assert.rejects(
    finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "abandoned", h.f.ctx, h.deps),
    /No durable task-native Episode ownership/,
  );
  assert.deepEqual(h.calls, beforeReplay);
  assert.equal(h.record, undefined);
});

test("cleanup-only finalization verifies merged Beads terminal publication without a task path", async () => {
  const h = beadsCleanupHarness("merged", { upstream: true, record: { integrationBranch: TASK_INTEGRATION_BRANCH } });
  assert.equal(h.record.provider, "beads");
  assert.equal("taskPath" in h.record, false);
  const result = await finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, "merged", h.f.ctx, h.deps);
  assert.equal(result.ownershipRemoved, true);
  assert.equal(h.record, undefined);
  assert.equal(h.cleanupGit.branch(h.f.root), TASK_INTEGRATION_BRANCH);
  assert.equal(h.calls.some(([kind]) => ["ancestor", "direct-remote"].includes(kind)), false);
  assert.equal(existsSync(h.sentinel), true);
  assert.deepEqual(h.calls.filter((call) => call[0] === "direct-remote"), []);
  assert.deepEqual(h.calls.filter(([kind]) => kind.startsWith("remove-")), [
    ["remove-upstream"], ["remove-runtime"], ["remove-worktree"], ["remove-branch"], ["remove-owner"],
  ]);
});

test("cleanup-only finalization verifies exact closed Beads abandonment without retaining a replay record", async () => {
  const h = beadsCleanupHarness("abandoned", { record: { integrationBranch: TASK_INTEGRATION_BRANCH } });
  await finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, "abandoned", h.f.ctx, h.deps);
  assert.equal(h.record, undefined);
  assert.equal(h.cleanupGit.branch(h.f.root), TASK_INTEGRATION_BRANCH);
  assert.equal(h.calls.some(([kind]) => ["ancestor", "direct-remote"].includes(kind)), false);
  assert.equal(existsSync(h.sentinel), true);
  assert.equal(h.calls.some(([kind]) => ["ancestor", "direct-remote"].includes(kind)), false);
  const before = structuredClone(h.calls);
  await assert.rejects(finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, "abandoned", h.f.ctx, h.deps), /No durable task-native Episode ownership/);
  assert.deepEqual(h.calls, before);
});

test("Beads cleanup accepts every combination of already absent resources without cleanup markers", async (t) => {
  for (const runtime of [true, false]) for (const worktree of [true, false]) for (const branch of [true, false]) for (const upstream of [true, false]) {
    const absent = Object.entries({ runtime, worktree, branch, upstream }).filter(([, present]) => !present).map(([key]) => key);
    await t.test(`absent: ${absent.join(",") || "none"}`, async () => {
      const h = beadsCleanupHarness("merged", { upstream: true, absent });
      await finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, "merged", h.f.ctx, h.deps);
      assert.equal(h.record, undefined);
      assert.equal(existsSync(h.sentinel), true);
      assert.deepEqual(h.calls.filter(([kind]) => kind.startsWith("remove-")), [
        ...(upstream ? [["remove-upstream"]] : []), ...(runtime ? [["remove-runtime"]] : []),
        ...(worktree ? [["remove-worktree"]] : []), ...(branch ? [["remove-branch"]] : []), ["remove-owner"],
      ]);
    });
  }
});

test("Beads cleanup retains unchanged ownership after partial failure and resumes from actual absence", async () => {
  const h = beadsCleanupHarness("merged", { upstream: true });
  const original = structuredClone(h.record);
  const removeWorktree = h.cleanup.removeWorktree;
  h.cleanup.removeWorktree = async () => { throw new Error("provider unavailable"); };
  await assert.rejects(finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, "merged", h.f.ctx, h.deps), /provider unavailable/);
  assert.deepEqual(h.record, original);
  assert.equal(h.state.runtime, undefined);
  assert.equal(h.state.upstream, undefined);
  assert.ok(h.state.worktree);
  h.cleanup.removeWorktree = removeWorktree;
  await finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, "merged", h.f.ctx, h.deps);
  assert.equal(h.record, undefined);
  assert.equal(h.calls.filter(([kind]) => kind === "remove-runtime").length, 1);
  assert.equal(h.calls.filter(([kind]) => kind === "remove-upstream").length, 1);
  assert.equal(existsSync(h.sentinel), true);
});

test("Beads cleanup refuses wrong terminal, publication, ancestry, and direct-remote evidence", async (t) => {
  const cases = [
    { name: "wrong Episode remote head", outcome: "merged", options: { remoteEpisodeHead: "d".repeat(40) }, pattern: /upstream branch is no longer exact/ },
    { name: "dirty Episode worktree", outcome: "merged", options: { dirtyEpisode: true }, pattern: /worktree is dirty or no longer exact/ },
    { name: "wrong resource head", outcome: "merged", options: { wrongHead: true }, pattern: /worktree is dirty or no longer exact/ },
  ];
  for (const scenario of cases) await t.test(scenario.name, async () => {
    const h = beadsCleanupHarness(scenario.outcome, scenario.options);
    await assert.rejects(
      finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, scenario.outcome, h.f.ctx, h.deps),
      scenario.pattern,
    );
    assert.equal(h.calls.some((call) => call[0].startsWith("remove-")), false);
    assert.equal(h.record.status, "active");
    assert.equal(existsSync(h.sentinel), true);
  });
});

test("both Beads outcomes carry full current native facts without terminal eligibility or paired proof", async (t) => {
  for (const outcome of ["merged", "abandoned"]) await t.test(outcome, async () => {
    const h = beadsCleanupHarness(outcome, { dirty: true, unpushedMain: true, unsafeAncestry: true, wrongReason: true, providerRewrite: true });
    const raw = { ...h.beadsTaskReader().nativeView, status: "custom_terminal", extensions: { exact: [null, "λ", { unknown: true }] } };
    delete raw.design;
    const preparation = { status: "ready", evidence: { revision: "r".repeat(32) },
      commands: [{ stdout: "local only\n", stderr: "native trailing commit failed\n", status: 0 }],
      observations: { workingSet: [{ table_name: "issues", staged: true, status: "modified" }], publication: { status: 1, stderr: "unavailable", stdout: "" } } };
    let transportReads = 0, taskReads = 0;
    h.deps.beadsTransport = () => { transportReads += 1; return preparation; };
    h.deps.beadsTaskReader = () => { taskReads += 1; return { provider: "beads", projectRoot: h.f.root, taskId: BEADS_TASK_ID, nativeStatus: raw.status, nativeView: raw }; };
    h.f.ctx.sessionManager.getHeader = () => ({ rlmDepth: 3 });
    h.deps.cleanupGit = { repositoryRoot: () => h.f.root, branch: () => "terminal-topic" };
    h.records.set("owner", { ...h.record, integrationBranch: "terminal-topic" });
    execFileSync("git", ["-C", h.f.root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-qm", "seed terminal observation fixture"]);
    execFileSync("git", ["-C", h.f.root, "branch", "-m", "terminal-topic"]);
    writeFileSync(join(h.f.root, "foreign-staged.txt"), "staged\n");
    execFileSync("git", ["-C", h.f.root, "add", "foreign-staged.txt"]);
    writeFileSync(join(h.f.root, "foreign-staged.txt"), "unstaged after staging\n");
    writeFileSync(join(h.f.root, "foreign-untracked.txt"), "untracked\n");
    const before = { head: execFileSync("git", ["-C", h.f.root, "rev-parse", "HEAD"], { encoding: "utf8" }),
      index: execFileSync("git", ["-C", h.f.root, "ls-files", "--stage"], { encoding: "utf8" }) };
    const result = await finalizeTaskEpisodeCleanup(BEADS_TASK_ID, h.episodeHead, outcome, h.f.ctx, h.deps);
    assert.equal(transportReads, 1); assert.equal(taskReads, 1);
    assert.deepEqual(result.providerTaskObservation.currentTask, raw);
    assert.equal("design" in result.providerTaskObservation.currentTask, false);
    assert.deepEqual(result.providerTaskObservation.preparation, preparation);
    assert.equal("publishedProviderRevision" in result.providerTaskObservation, false);
    assert.match(result.providerTaskObservation.code.workingTree.stdout, /foreign-staged.txt/);
    assert.equal(h.calls.some(([kind]) => kind === "clean" || kind === "direct-remote"), false);
    assert.equal(execFileSync("git", ["-C", h.f.root, "rev-parse", "HEAD"], { encoding: "utf8" }), before.head);
    assert.equal(execFileSync("git", ["-C", h.f.root, "ls-files", "--stage"], { encoding: "utf8" }), before.index);
    assert.equal(readFileSync(join(h.f.root, "foreign-staged.txt"), "utf8"), "unstaged after staging\n");
    assert.equal(readFileSync(join(h.f.root, "foreign-untracked.txt"), "utf8"), "untracked\n");
    assert.equal(existsSync(h.sentinel), true);
  });
});

test("registered Backlog cleanup returns bounded committed evidence for both outcomes and history layouts", async (t) => {
  const backlog = process.platform === "linux" && existsSync("/usr/local/bin/backlog")
    ? "/usr/local/bin/backlog"
    : fileURLToPath(new URL("../deps/backlog/dist/backlog", import.meta.url));
  if (!existsSync(backlog)) { t.skip("managed backlog executable unavailable"); return; }
  const scenarios = [
    { topology: "branch-local", outcome: "merged" },
    { topology: "branch-local", outcome: "abandoned" },
    { topology: "independent", outcome: "merged", prior: "legacy" },
    { topology: "independent", outcome: "abandoned", prior: "legacy" },
    { topology: "independent", outcome: "merged", prior: "git-reference" },
    { topology: "independent", outcome: "merged", prior: "missing-commit" },
    { topology: "independent", outcome: "merged", prior: "wrong-ticket" },
  ];
  for (const { topology, outcome, prior } of scenarios) {
    await t.test([topology, outcome, prior].filter(Boolean).join(", "), async (t) => {
      const independent = topology === "independent";
      const h = cleanupHarness(outcome);
      const { root } = h.f;
      const remote = mkdtempSync(join(tmpdir(), "prime-claw-terminal-remote-"));
      t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(remote, { recursive: true, force: true }); });
      const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
      const setGitIdentity = (cwd) => {
        git(cwd, "config", "user.name", "Terminal fixture");
        git(cwd, "config", "user.email", "terminal@example.invalid");
      };
      git(remote, "init", "-q", "--bare");
      setGitIdentity(root);
      git(root, "symbolic-ref", "HEAD", "refs/heads/main");
      git(root, "commit", "--allow-empty", "-qm", "Code baseline");
      git(root, "remote", "add", "origin", remote);
      git(root, "push", "-qu", "origin", "main");
      const processRunner = new ProcessCommandRunner();
      let repository = root;
      let store = join(root, "backlog");
      if (independent) {
        const prepared = prepareTaskHistoryWorkspace({ primaryRoot: root, runner: processRunner });
        assert.equal(prepared.status, "prepared");
        repository = store = prepared.storeDir;
        setGitIdentity(store);
      } else {
        mkdirSync(store);
        writeFileSync(join(store, "config.yml"), "project_name: Terminal fixture\nremote_operations: false\ncheck_active_branches: false\n");
      }
      const runNative = (...args) => execFileSync(backlog, args, { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
      runNative("task", "create", "Terminal observation fixture", "--status", "In Progress", "--plain");
      const taskId = JSON.parse(execFileSync(backlog, ["task", "list", "--json"], { cwd: root, encoding: "utf8" })).tasks[0].id;
      const task = JSON.parse(execFileSync(backlog, ["task", "view", "--json", "--", taskId], { cwd: root, encoding: "utf8" })).task;
      const activePath = independent ? task.path.slice(store.slice(root.length + 1).length + 1) : task.path;
      const archivedPath = activePath.replace(/(^|\/)tasks\//, "$1archive/tasks/");
      assert.notEqual(activePath, archivedPath);
      const commitTask = (message) => {
        git(repository, "add", "-A", "--", independent ? "." : "backlog");
        git(repository, "commit", "-qm", message);
        return git(repository, "rev-parse", "HEAD");
      };
      const activeFile = join(repository, activePath);
      const priorBytes = readFileSync(activeFile);
      if (prior === "wrong-ticket") {
        const foreign = priorBytes.toString().replace(/^id: .*$/m, "id: TASK-9999");
        assert.notEqual(foreign, priorBytes.toString());
        writeFileSync(activeFile, foreign);
      }
      const priorHead = commitTask("Record initial task");
      if (prior === "wrong-ticket") writeFileSync(activeFile, priorBytes);
      if (prior === "git-reference") {
        git(store, "commit", "--allow-empty", "-qm", "Advance published history from recorded revision");
      }
      const publishedHead = git(repository, "rev-parse", "HEAD");
      if (independent) git(store, "push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
      const ticketSentinel = "TERMINAL_TICKET_BODY_MUST_NOT_BE_IN_TOOL_OUTPUT";
      // Keep individual argument sizes small, but grow the native ticket beyond the buffered runner's default limit.
      const largeTicket = prior === undefined || prior === "legacy";
      const chunk = `${ticketSentinel} λ\n`.repeat(2000);
      for (let i = 0; i < (largeTicket ? 14 : 1); i++) {
        runNative("task", "edit", "--plain", "--append-notes", chunk, "--", taskId);
      }
      const workingSentinel = "UNCOMMITTED_TERMINAL_EDIT_MUST_NOT_BE_RETURNED";
      let currentPath = activePath;
      if (outcome === "abandoned") {
        runNative("task", "edit", "--plain", "--final-summary", "Abandonment's exact committed summary — λ", "--", taskId);
        runNative("task", "archive", "--", taskId);
        currentPath = archivedPath;
      } else {
        runNative("task", "edit", "--plain", "--status", "Done", "--", taskId);
      }
      const localHead = commitTask(`Record ${outcome} ticket`);
      const expected = readFileSync(join(repository, currentPath));
      if (largeTicket) assert.ok(expected.length > 1024 * 1024);
      if (outcome === "merged") {
        runNative("task", "edit", "--plain", "--append-notes", workingSentinel, "--", taskId);
        assert.ok(readFileSync(join(repository, currentPath)).includes(workingSentinel));
      }
      const priorSentinel = "LEGACY_OWNER_SNAPSHOT_MUST_NOT_BE_IN_TOOL_OUTPUT";
      const priorRevision = prior === "missing-commit" ? "0".repeat(40) : priorHead;
      const priorReference = { kind: "backlog-git", commit: priorRevision, path: activePath,
        repository: { topology, identity: createHash("sha256").update(`remote:${remote}`).digest("hex") },
      };
      const taskEvidence = prior === "git-reference" || prior === "wrong-ticket" ? priorReference
        : { kind: "task-view", task: { ...task, description: priorSentinel } };
      h.records.set("owner", activeTaskRecord(h.f, { taskId, taskPath: task.path,
        ...(independent ? { provider: "backlog", providerRevision: priorRevision, taskEvidence } : {}),
      }));
      const guideRoot = join(root, "plugin");
      mkdirSync(join(guideRoot, "skills", "prime-claw-oversee-episode"), { recursive: true });
      writeFileSync(join(guideRoot, "skills", "prime-claw-oversee-episode", "SKILL.md"), "EDITED BACKLOG TERMINAL POLICY");
      const guard = {
        run(command, args, options) {
          assert.equal(command, "git", "terminal observation must not buffer native task output");
          assert.ok(!args.includes("show"), "terminal observation must not buffer a Git ticket blob");
          assert.ok(!args.includes("cat-file") || args.some(arg => ["-e", "-s", "-t"].includes(arg)), "only Git blob metadata may be buffered");
          return processRunner.run(command, args, options);
        },
      };
      const tools = new Map();
      createReviewedPlanExtension({ guideRoot, ownership: h.ownership, taskCleanupGit: h.cleanupGit,
        taskCleanup: h.cleanup, taskRunner: guard, taskResolver() { assert.fail("terminal observation must not resolve a working native view"); },
        taskActions: { cleanup: (id, head, request, ctx, deps) => finalizeTaskEpisodeCleanup(id, head, request, ctx, {
          ...deps, inspectTaskHistory: () => ({ status: "ready", present: false, storeDir: join(h.f.worktree, "backlog") }),
          cleanupTaskHistory: () => ({ status: "cleaned", storeDir: join(h.f.worktree, "backlog") }),
        }) },
      })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {}, sendMessage() {}, sendUserMessage() { throw new Error("no queue"); } });
      const result = await tools.get("finalize_task_episode").execute("cleanup", { taskId, episodeHead: h.episodeHead, outcome }, undefined, undefined, h.f.ctx);
      assert.equal(result.isError, undefined, result.content[0].text.slice(0, 1024));
      const body = result.content[0].text;
      const details = JSON.stringify(result.details);
      for (const compact of [body, details]) {
        assert.ok(Buffer.byteLength(compact) < 64 * 1024);
        for (const sentinel of [ticketSentinel, workingSentinel, priorSentinel]) assert.ok(!compact.includes(sentinel));
      }
      assert.deepEqual(JSON.parse(body.slice(body.indexOf("\n") + 1)), JSON.parse(details));
      const observed = result.details.result.providerTaskObservation;
      assert.equal("currentTask" in observed, false);
      if (independent) {
        assert.equal(observed.previousProviderRevision, priorRevision);
        if (prior === "missing-commit" || prior === "wrong-ticket") {
          assert.deepEqual(observed.previousTaskEvidence, { availability: "unavailable" });
        } else {
          assert.deepEqual(observed.previousTaskEvidence, { availability: "available", evidence: priorReference });
        }
        assert.equal(observed.history.head.status, 0);
        assert.equal(observed.history.head.stdout.trim(), localHead);
        assert.equal(observed.history.publication.status, 0);
        assert.equal(observed.history.publication.stdout.trim(), `${publishedHead}\t${TASK_HISTORY_REF}`);
        assert.notEqual(localHead, publishedHead);
        if (prior === "git-reference") assert.equal(new Set([priorRevision, publishedHead, localHead]).size, 3);
      } else {
        assert.equal("previousTaskEvidence" in observed, false);
      }
      if (outcome === "merged") {
        assert.equal("archived" in observed, false);
      } else {
        assert.deepEqual(observed.active, { availability: "absent" });
      }
      const entry = outcome === "merged" ? observed.active : observed.archived;
      assert.deepEqual(entry, { availability: "available", evidence: {
        kind: "backlog-git", commit: localHead, path: currentPath,
        repository: { topology, identity: entry.evidence.repository.identity },
      } });
      assert.match(entry.evidence.repository.identity, /^[0-9a-f]{64}$/);
      // Move HEAD and the working checkout independently of the historical evidence.
      git(repository, "commit", "--allow-empty", "-qm", "Advance after terminal observation");
      assert.notEqual(git(repository, "rev-parse", "HEAD"), localHead);
      const selected = { root: repository, topology, remote: independent ? "origin" : null };
      await assertCommittedContinuationBytes(selected, taskId, entry.evidence, expected);
      if (observed.previousTaskEvidence?.availability === "available") {
        await assertCommittedContinuationBytes(selected, taskId, observed.previousTaskEvidence.evidence, priorBytes);
      }
      assert.equal(result.details.guidance, "EDITED BACKLOG TERMINAL POLICY");
      assert.equal(h.record, undefined); assert.ok(h.foreignRecord);
    });
  }
});

test("registered default cleanup returns edited guidance and native facts in actual tool text/details", async () => {
  const h = beadsCleanupHarness("abandoned", { wrongReason: true, providerBlocked: true });
  const guideRoot = join(h.f.root, "plugin");
  mkdirSync(join(guideRoot, "skills", "prime-claw-oversee-episode"), { recursive: true });
  const guide = "EDITED TERMINAL POLICY: judge current native facts and operator outcomes here.";
  writeFileSync(join(guideRoot, "skills", "prime-claw-oversee-episode", "SKILL.md"), guide);
  const tools = new Map();
  createReviewedPlanExtension({ guideRoot, ownership: h.ownership, taskCleanupGit: h.cleanupGit,
    taskCleanup: h.cleanup, taskResolver: h.deps.taskResolver,
    taskCleanupBeadsTransport: h.beadsTransport, taskCleanupBeadsTaskReader: h.beadsTaskReader,
  })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {}, sendMessage() {}, sendUserMessage() { throw new Error("no new assignment or queue"); } });
  const tool = tools.get("finalize_task_episode");
  assert.deepEqual(tool.promptGuidelines, []);
  assert.doesNotMatch(tool.description + tool.promptSnippet, /operator-authorized|committed and pushed|only.*Conversation|canonical main/);
  const result = await tool.execute("cleanup", { taskId: BEADS_TASK_ID, episodeHead: h.episodeHead, outcome: "abandoned" }, undefined, undefined, h.f.ctx);
  assert.equal(result.isError, undefined);
  const textDetails = JSON.parse(result.content[0].text.slice(result.content[0].text.indexOf("\n") + 1));
  assert.deepEqual(textDetails, result.details);
  assert.equal(result.details.guidance, guide);
  assert.deepEqual(result.details.result.providerTaskObservation.currentTask, h.beadsTaskReader().nativeView);
  assert.equal(result.details.result.providerTaskObservation.preparation.code, "publication-authority");
  assert.equal(existsSync(h.sentinel), true);
});

test("registered cleanup returns native observations on one real resource failure, without retry", async () => {
  const h = beadsCleanupHarness("merged");
  const original = structuredClone(h.record);
  let attempts = 0;
  h.cleanup.removeWorktree = async () => { attempts += 1; throw new Error("native removal refused"); };
  const guideRoot = join(h.f.root, "plugin");
  mkdirSync(join(guideRoot, "skills", "prime-claw-oversee-episode"), { recursive: true });
  writeFileSync(join(guideRoot, "skills", "prime-claw-oversee-episode", "SKILL.md"), "TERMINAL POLICY");
  const tools = new Map();
  createReviewedPlanExtension({ guideRoot, ownership: h.ownership, taskCleanupGit: h.cleanupGit,
    taskCleanup: h.cleanup, taskResolver: h.deps.taskResolver,
    taskCleanupBeadsTransport: h.beadsTransport, taskCleanupBeadsTaskReader: h.beadsTaskReader,
  })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {}, sendMessage() {}, sendUserMessage() { throw new Error("no queue"); } });
  const result = await tools.get("finalize_task_episode").execute("cleanup", { taskId: BEADS_TASK_ID, episodeHead: h.episodeHead, outcome: "merged" }, undefined, undefined, h.f.ctx);
  assert.equal(result.isError, true); assert.equal(attempts, 1);
  assert.equal(result.details.error, "native removal refused");
  assert.deepEqual(result.details.providerTaskObservation.currentTask, h.beadsTaskReader().nativeView);
  assert.deepEqual(JSON.parse(result.content[0].text.slice(result.content[0].text.indexOf("\n") + 1)), result.details);
  assert.deepEqual(h.record, original);
  assert.equal(h.state.runtime, undefined); assert.ok(h.state.worktree);
  assert.equal(result.details.providerTaskObservation.cleanupFailure.stage, "worktree-removal");
  assert.equal(result.details.providerTaskObservation.resources.runtime, undefined);
  assert.deepEqual(result.details.providerTaskObservation.resources, h.state);
});

test("cleanup-only task finalization accepts every combination of already absent exact resources", async (t) => {
  for (const runtime of [true, false]) for (const worktree of [true, false]) for (const branch of [true, false]) {
    const absent = Object.entries({ runtime, worktree, branch }).filter(([, present]) => !present).map(([key]) => key);
    await t.test(`absent: ${absent.join(",") || "none"}`, async () => {
      const h = cleanupHarness("merged", { absent });
      await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps);
      assert.equal(h.record, undefined);
      assert.deepEqual(h.calls.filter((call) => call[0].startsWith("remove-")), [
        ...(runtime ? [["remove-runtime"]] : []), ...(worktree ? [["remove-worktree"]] : []),
        ...(branch ? [["remove-branch"]] : []), ["remove-owner"],
      ]);
    });
  }
});

test("cleanup-only task finalization preserves ordinary ownership on failure and rereads actual state on a later call", async () => {
  const h = cleanupHarness();
  const original = structuredClone(h.record);
  const removeWorktree = h.cleanup.removeWorktree;
  let attempts = 0;
  h.cleanup.removeWorktree = async () => { attempts += 1; throw new Error("bounded provider error"); };
  await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), /bounded provider error/);
  assert.equal(attempts, 1);
  assert.deepEqual(h.record, original);
  assert.equal(h.state.runtime, undefined);
  assert.ok(h.state.worktree);
  h.cleanup.removeWorktree = removeWorktree;
  await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps);
  assert.equal(h.record, undefined);
  assert.equal(h.calls.filter(([kind]) => kind === "remove-runtime").length, 1);
});

test("cleanup failure reports fresh partial resources and preserves the original upstream refusal", async () => {
  const h = cleanupHarness("merged", { upstream: true });
  const original = structuredClone(h.record);
  const refusal = new Error("pre-push policy: remote branch deletion refused");
  let attempts = 0;
  h.cleanup.removeUpstream = async () => { attempts += 1; throw refusal; };
  await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), (error) => {
    assert.equal(error, refusal);
    const observation = error.providerTaskObservation;
    assert.equal(observation.cleanupFailure.stage, "upstream-removal");
    assert.ok(observation.resources.runtime, "upstream refusal preserves the runtime");
    assert.deepEqual(observation.resources, h.state);
    assert.deepEqual(observation.cleanupFailure.resources, { availability: "observed", snapshot: h.state });
    assert.ok(observation.resources.worktree); assert.ok(observation.resources.branch); assert.ok(observation.resources.upstream);
    return true;
  });
  assert.equal(attempts, 1);
  assert.deepEqual(h.record, original);
  assert.equal(h.calls.some(([kind]) => ["remove-worktree", "remove-branch", "remove-owner"].includes(kind)), false);
});

test("cleanup failure observes delete-then-throw without continuing or recreating resources", async () => {
  const h = cleanupHarness();
  const original = structuredClone(h.record);
  const refusal = new Error("worktree post-removal inspection refused");
  h.cleanup.removeWorktree = async () => { delete h.state.worktree; throw refusal; };
  await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), (error) => {
    assert.equal(error, refusal);
    const { resources, cleanupFailure } = error.providerTaskObservation;
    assert.equal(cleanupFailure.stage, "worktree-removal");
    assert.ok(cleanupFailure.lastVerifiedResources.worktree);
    assert.equal(resources.runtime, undefined); assert.equal(resources.worktree, undefined);
    assert.ok(resources.branch);
    return true;
  });
  assert.deepEqual(h.record, original);
  assert.equal(h.calls.some(([kind]) => ["remove-branch", "remove-owner"].includes(kind)), false);
});

test("cleanup failure marks failed readback unavailable rather than replacing the original refusal", async () => {
  const h = cleanupHarness();
  const original = structuredClone(h.record);
  const inspect = h.cleanup.inspect;
  const refusal = new Error("original runtime deletion refusal");
  let failed = false;
  h.cleanup.removeRuntime = async () => { failed = true; throw refusal; };
  h.cleanup.inspect = async (...args) => {
    if (failed) throw new Error("daemon inventory unavailable");
    return inspect(...args);
  };
  await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), (error) => {
    assert.equal(error, refusal);
    const observation = error.providerTaskObservation;
    assert.equal("resources" in observation, false);
    assert.equal(observation.cleanupFailure.stage, "runtime-removal");
    assert.deepEqual(observation.cleanupFailure.resources, { availability: "unavailable", error: "daemon inventory unavailable" });
    assert.ok(observation.cleanupFailure.lastVerifiedResources.runtime);
    return true;
  });
  assert.deepEqual(h.record, original);
});

test("cleanup failure reports observed ref drift without approving further cleanup", async () => {
  const h = cleanupHarness();
  const original = structuredClone(h.record);
  h.cleanup.removeWorktree = async () => { delete h.state.worktree; h.state.branch.head = "d".repeat(40); };
  await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), (error) => {
    assert.match(error.message, /branch is no longer exact/);
    assert.equal(error.providerTaskObservation.cleanupFailure.stage, "worktree-removal");
    assert.equal(error.providerTaskObservation.resources.branch.head, "d".repeat(40));
    assert.equal(error.providerTaskObservation.resources.worktree, undefined);
    return true;
  });
  assert.deepEqual(h.record, original);
  assert.equal(h.calls.some(([kind]) => ["remove-branch", "remove-owner"].includes(kind)), false);
});

test("cleanup failure observes nested task-history removal and contains secondary inspection failures", async (t) => {
  for (const unavailable of [false, true]) await t.test(`history readback unavailable: ${unavailable}`, async () => {
    const taskPath = "backlog/tasks/primeclaw-10.38.md";
    const h = cleanupHarness("merged", { upstream: true, record: {
      provider: "backlog", providerRevision: "e".repeat(40),
      taskEvidence: { task: { id: "PRIMECLAW-10.38", path: taskPath, status: "In Progress", title: "Task-native lifecycle" } },
    } });
    const original = structuredClone(h.record);
    h.deps.observeTaskHistory = () => ({ status: "ready", storeDir: join(h.f.root, "backlog"), head: "f".repeat(40) });
    let present = true;
    h.deps.inspectTaskHistory = () => {
      if (!present && unavailable) throw new Error("task history readback failed");
      return { status: "ready", storeDir: join(h.f.worktree, "backlog"), present };
    };
    h.deps.cleanupTaskHistory = () => { present = false; return { status: "cleaned", storeDir: join(h.f.worktree, "backlog") }; };
    const refusal = new Error("late runtime removal refuses");
    h.cleanup.removeRuntime = async () => { throw refusal; };
    await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), (error) => {
      assert.equal(error, refusal);
      const failure = error.providerTaskObservation.cleanupFailure;
      assert.equal(failure.stage, "runtime-removal");
      assert.deepEqual(failure.taskHistory, unavailable
        ? { availability: "unavailable", error: "task history readback failed" }
        : { status: "ready", storeDir: join(h.f.worktree, "backlog"), present: false });
      assert.ok(error.providerTaskObservation.resources.runtime);
      assert.equal(error.providerTaskObservation.resources.upstream, undefined);
      return true;
    });
    assert.deepEqual(h.record, original);
    assert.equal(h.calls.some(([kind]) => ["remove-worktree", "remove-branch", "remove-owner"].includes(kind)), false);
  });
});

test("cleanup-only task finalization requires verified absence and unchanged ownership before owner deletion", async (t) => {
  await t.test("provider no-op", async () => {
    const h = cleanupHarness(); const original = structuredClone(h.record);
    h.cleanup.removeRuntime = async () => {};
    await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), /runtime removal was not verified/);
    assert.deepEqual(h.record, original);
    assert.equal(h.calls.some(([kind]) => kind === "remove-owner"), false);
  });
  await t.test("owner changed during resource removal", async () => {
    const h = cleanupHarness();
    h.cleanup.removeBranch = async () => {
      delete h.state.branch;
      h.records.set("owner", { ...h.record, updatedAt: "changed" });
    };
    await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), /ownership changed during cleanup/);
    assert.equal(h.record.updatedAt, "changed");
    assert.equal(h.calls.some(([kind]) => kind === "remove-owner"), false);
  });
});

test("cleanup-only task finalization refuses unsafe identity or terminal evidence before mutation", async (t) => {
  for (const [field, value] of [["ownerSessionId", "foreign-owner"], ["taskId", "PRIMECLAW-foreign"]]) {
    await t.test(`wrong ${field} from a subdirectory`, async () => {
      const h = cleanupHarness();
      const record = { ...h.record, [field]: value };
      h.records.set("owner", record);
      const resources = structuredClone(h.state);
      const cwd = join(h.f.root, "ordinary-subdirectory");
      mkdirSync(cwd);
      await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", {
        ...h.f.ctx, cwd,
      }, h.deps), new RegExp(`conflicts on ${field}`));
      assert.deepEqual(h.record, record);
      assert.deepEqual(h.state, resources);
      assert.deepEqual(h.calls, []);
    });
  }
  for (const [name, options, pattern] of [
    ["busy runtime", { busy: true }, /Episode has not completed its work/],
    ["dirty Episode", { dirtyEpisode: true }, /worktree is dirty/],
    ["unpushed Episode", { unpushedEpisode: true }, /upstream branch is no longer exact/],
  ]) await t.test(name, async () => {
    const h = cleanupHarness("merged", options); const original = structuredClone(h.record);
    await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), pattern);
    assert.deepEqual(h.record, original);
    assert.equal(h.calls.some(([kind]) => kind.startsWith("remove-")), false);
  });
  for (const [name, resource, change, pattern] of [
    ["runtime CWD", "runtime", { cwd: "/foreign" }, /runtime is no longer exact/],
    ["worktree identity", "worktree", { path: "/foreign" }, /worktree is dirty or no longer exact/],
    ["branch head", "branch", { head: "d".repeat(40) }, /branch is no longer exact/],
  ]) await t.test(name, async () => {
    const h = cleanupHarness(); Object.assign(h.state[resource], change);
    await assert.rejects(finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, h.deps), pattern);
    assert.equal(h.calls.some(([kind]) => kind.startsWith("remove-")), false);
  });
  await t.test("abandonment archive is returned as native evidence, not a coded eligibility rule", async () => {
    const h = cleanupHarness("abandoned", { notArchived: true });
    const result = await finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "abandoned", h.f.ctx, h.deps);
    assert.deepEqual(result.providerTaskObservation.archived, { availability: "unavailable" });
    assert.equal(h.record, undefined);
  });});

function linkedBranchLocalContinuation(t) {
  const f = harness({ list: (_count, session) => [session] });
  t.after(() => rmSync(f.root, { recursive: true, force: true }));
  const taskId = "PRIMECLAW-10.38", path = "backlog/tasks/primeclaw-10.38 - [Continuation].md";
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  const commit = (cwd, message, ...paths) => {
    git(cwd, "--literal-pathspecs", "add", "-f", "--", ...paths);
    git(cwd, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", message);
    return git(cwd, "rev-parse", "HEAD");
  };
  const ticket = (marker, status = "In Progress", id = taskId) => Buffer.from(
    `---\ntitle: Continuation\nid: '${id}'\nstatus: ${status}\n---\n\n## Implementation Plan\n\n${marker}-early-原文\n${"x".repeat(5_000)}\n${marker}-late-終端🚀\n`,
  );
  const put = (cwd, bytes) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), bytes);
  };
  git(f.root, "symbolic-ref", "HEAD", `refs/heads/${TASK_INTEGRATION_BRANCH}`);
  const policies = [".prime-claw/workflows/handoff.md", ".agents/skills/execute/SKILL.md"];
  const baseRef = commit(f.root, "base with no ticket", ...policies);
  rmSync(f.worktree, { recursive: true, force: true });
  git(f.root, "worktree", "add", "-qb", f.wt.branch, f.worktree, baseRef);
  const main = ticket("COMMITTED-INTEGRATION", "Blocked"), episode = ticket("COMMITTED-EPISODE", "Ready for Merge");
  put(f.root, main); put(f.worktree, episode);
  const mainHead = commit(f.root, "integration checkpoint", path);
  const episodeHead = commit(f.worktree, "Episode checkpoint", path);
  const initial = activeTaskRecord(f, { taskPath: path, baseRef, head: baseRef, integrationBranch: TASK_INTEGRATION_BRANCH });
  f.ownership.write(f.root, initial);
  f.calls.length = 0;
  const requests = [];
  const publisher = new PrimeSessionPublisher({
    async request(request) {
      assert.equal(request.type, "prompt");
      assert.equal(request.activeSessionId, "route");
      assert.equal(f.nativeEntries.length, 1, "the exact observation is durable before admission");
      assert.deepEqual(f.record, initial, "legacy ownership must not advance before admission");
      requests.push(request);
      return { success: true, data: {} };
    }, close() {},
  });
  publisher.list = f.publisher.list;
  publisher.getState = f.publisher.getState;
  const tools = new Map();
  createReviewedPlanExtension({ ...f.deps, git: new CliGitAdapter(), publisher,
    taskRunner: noBufferedBacklogRunner(),
    taskResolver: () => { throw new Error("must not use a mutable native view"); },
    prepareEpisodeTaskHistory: () => { throw new Error("must not prepare independent history"); },
    conversationAfterHandoff: async () => ({ outcome: "skipped", reason: "fixture" }),
  })({ registerCommand() {}, registerTool(tool) { tools.set(tool.name, tool); }, on() {},
    sendUserMessage() { throw new Error("unexpected ordinary chat"); }, async sendMessage() {} });
  const run = (mode) => tools.get("handoff_task_episode").execute("branch-local", {
    taskId, guidance: "bounded branch-local focus", ...(mode ? { mode } : {}),
  }, undefined, undefined, f.ctx);
  return { f, taskId, path, main, episode, baseRef, initial, mainHead, episodeHead, git, commit, ticket, put, requests, run };
}

test("registered branch-local handoff and execute-only cite exact linked-worktree commits despite dirty ticket decoys", async (t) => {
  for (const mode of [undefined, "execute-only"]) await t.test(mode ?? "ordinary", async (t) => {
    const h = linkedBranchLocalContinuation(t), { f } = h;
    const decoys = [h.ticket("MUTABLE-INTEGRATION"), h.ticket("MUTABLE-EPISODE")];
    h.put(f.root, decoys[0]); h.put(f.worktree, decoys[1]);
    writeFileSync(join(f.worktree, ".prime-claw/workflows/handoff.md"), "EDITED HANDOFF POLICY\n");
    writeFileSync(join(f.worktree, ".agents/skills/execute/SKILL.md"), "EDITED EXECUTE POLICY\n");
    const roots = [f.root, f.worktree];
    const indices = roots.map(root => h.git(root, "ls-files", "--stage"));
    const result = await h.run(mode);
    assert.equal(result.isError, undefined, result.content[0].text);
    assert.equal(h.requests.length, mode ? 1 : 2);
    const prompts = h.requests.map(request => request.message);
    assert.match(prompts[0], mode ? /EDITED EXECUTE POLICY/ : /EDITED HANDOFF POLICY/);
    if (!mode) assert.match(prompts[1], /EDITED EXECUTE POLICY/);
    const { providerTaskObservation: observation } = readHandoffObservation(f, result.details.observationReference, prompts);
    const repository = { topology: "branch-local", identity: createHash("sha256").update(`local:${realpathSync(join(f.root, ".git"))}`).digest("hex") };
    const ref = (commit) => ({ kind: "backlog-git", repository, commit, path: h.path });
    assert.deepEqual(observation.mainTaskEvidence, ref(h.mainHead));
    assert.deepEqual(observation.currentTaskEvidence, ref(h.episodeHead));
    assert.deepEqual(Object.keys(observation).sort(), ["currentTaskEvidence", "episodeCode", "mainTaskEvidence"]);
    assert.equal(observation.episodeCode.head, h.episodeHead);
    assert.match(observation.episodeCode.status.stdout, /Continuation/);
    assert.equal(f.nativeEntries.length, 1);
    if (mode) {
      assert.equal(result.details.factualUpdate, "completed");
      assert.deepEqual(f.record, { ...h.initial, head: h.episodeHead, updatedAt: f.record.updatedAt });
      assert.deepEqual(f.calls.map(([kind]) => kind), ["append", "ownership"]);
    } else {
      assert.deepEqual(f.record, h.initial, "ordinary branch-local handoff has no provider or owner row advance");
      assert.deepEqual(f.calls.map(([kind]) => kind), ["append"]);
    }
    for (const [index, root] of roots.entries()) {
      assert.deepEqual(readFileSync(join(root, h.path)), decoys[index]);
      assert.equal(h.git(root, "rev-parse", "HEAD"), [h.mainHead, h.episodeHead][index]);
      assert.equal(h.git(root, "ls-files", "--stage"), indices[index]);
      const advanced = h.ticket(`ADVANCED-${index}`);
      h.put(root, advanced);
      h.commit(root, "advance code checkout", h.path);
    }
    await assertCommittedContinuationBytes({ root: f.root, topology: repository.topology, remote: null }, h.taskId, observation.mainTaskEvidence, h.main);
    await assertCommittedContinuationBytes({ root: f.worktree, topology: repository.topology, remote: null }, h.taskId, observation.currentTaskEvidence, h.episode);
    const diff = h.git(f.worktree, "--literal-pathspecs", "diff", "--unified=0", observation.mainTaskEvidence.commit,
      observation.currentTaskEvidence.commit, "--", h.path);
    assert.match(diff, /-COMMITTED-INTEGRATION-late-終端🚀/);
    assert.match(diff, /\+COMMITTED-EPISODE-late-終端🚀/);
    for (const surface of [...prompts, JSON.stringify(result), readFileSync(f.ctx.sessionManager.getSessionFile(), "utf8")]) {
      assert.doesNotMatch(surface, /COMMITTED-(?:INTEGRATION|EPISODE)|MUTABLE-(?:INTEGRATION|EPISODE)/);
    }
  });
});

test("registered branch-local continuation refuses missing or wrong committed evidence before journaling or delivery", async (t) => {
  for (const mode of [undefined, "execute-only"]) for (const checkpoint of ["integration", "Episode"]) {
    await t.test(`${mode ?? "ordinary"}: ${checkpoint}`, async (t) => {
      const h = linkedBranchLocalContinuation(t), { f } = h;
      const root = checkpoint === "integration" ? f.root : f.worktree;
      if (checkpoint === "integration") unlinkSync(join(root, h.path));
      else h.put(root, h.ticket("PRIVATE-FOREIGN-TICKET", "In Progress", "PRIMECLAW-99"));
      const invalidHead = h.commit(root, "invalid committed checkpoint", h.path);
      h.put(root, h.ticket("PRIVATE-VALID-MUTABLE-DECOY"));
      const journal = f.ctx.sessionManager.getSessionFile();
      const before = readFileSync(journal, "utf8");
      const result = await h.run(mode);
      assert.equal(result.isError, true);
      assert.match(result.content[0].text, new RegExp(`Branch-local Backlog ${checkpoint} evidence at ${invalidHead}`));
      if (mode) {
        assert.equal(result.details.stoppedAt, "provider preparation");
        assert.equal(result.details.executeOutcome, "not_attempted");
        assert.equal(result.details.factualUpdate, "not_attempted");
      }
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE-FOREIGN|PRIVATE-VALID|PRIMECLAW-99/);
      assert.deepEqual(h.requests, []);
      assert.deepEqual(f.nativeEntries, []);
      assert.deepEqual(f.calls, []);
      assert.equal(readFileSync(journal, "utf8"), before);
      assert.deepEqual(f.record, h.initial);
    });
  }
});

test("task-native handoff allows unrelated dirty main paths", async () => {
  const f = branchLocalHandoffHarness({ list: (_count, session) => [session] });
  commitMainTask(f, "In Progress");
  writeFileSync(join(f.root, "unrelated.txt"), "uncommitted unrelated work\n");
  const cliGit = new CliGitAdapter();
  f.git.pathStatus = (repo, path) => cliGit.pathStatus(repo, path);
  f.ownership.write(f.root, activeTaskRecord(f));
  f.calls.length = 0;
  const result = await handoffTaskEpisode(
    "PRIMECLAW-10.38", "continue", f.ctx,
    f.deps,
  );
  assert.equal(result.admitted, true);
  assert.equal(f.calls.filter((value) => value[0] === "handoff").length, 1);
  assert.match(execFileSync("git", ["-C", f.root, "status", "--porcelain", "--", "unrelated.txt"], { encoding: "utf8" }), /unrelated\.txt/);
});

test("task-native handoff preserves exact Orca identity without allocating resources", async () => {
  const f = branchLocalHandoffHarness({ list: (_count, session) => [session] });
  f.ownership.write(f.root, activeTaskRecord(f, {
    engine: "orca",
    projectSetupId: f.wt.projectSetupId,
    worktreeId: f.wt.id,
    worktreeIdentity: f.wt.identity,
    terminalHandle: "terminal",
  }));
  const result = await handoffTaskEpisode(
    "PRIMECLAW-10.38", "continue", f.ctx,
    f.deps,
  );
  assert.equal(result.taskId, "PRIMECLAW-10.38");
  assert.equal(f.calls.filter((value) => value[0] === "orca-show").length, 1);
  assert.equal(f.calls.filter((value) => value[0] === "handoff").length, 1);
  assert.equal(f.calls.some((value) => ["orca-create", "auto-create", "fresh"].includes(value[0])), false);
});

test("task-native handoff retains active resource identity without branch, role or dirt approval", async (t) => {
  await t.test("non-active ownership", async () => {
    const f = branchLocalHandoffHarness({ record: taskReservation() });
    await assert.rejects(
      handoffTaskEpisode(
        "PRIMECLAW-10.38", "continue", f.ctx,
        f.deps,
      ),
      /ownership is provisioning/,
    );
    assert.equal(f.calls.some((value) => value[0] === "handoff"), false);
  });
  await t.test("omitted integration target stays bound to main after a checkout switch", async () => {
    const f = branchLocalHandoffHarness();
    const original = activeTaskRecord(f);
    f.ownership.write(f.root, original);
    f.git.branch = () => "feature";
    await assert.rejects(
      handoffTaskEpisode(
        "PRIMECLAW-10.38", "continue", f.ctx,
        f.deps,
      ),
      /recorded integration branch main; found feature/,
    );
    assert.deepEqual(f.record, original);
    assert.equal(f.calls.some((value) => value[0] === "handoff"), false);
  });
  await t.test("primary branch, role depth and dirty code are facts, not eligibility", async () => {
    const f = branchLocalHandoffHarness({ list: (_count, session) => [session] });
    f.ownership.write(f.root, activeTaskRecord(f, { integrationBranch: "selected-integration" }));
    f.git.branch = (cwd) => cwd === f.root ? "selected-integration" : f.wt.branch;
    f.ctx.sessionManager.getHeader = () => ({ rlmDepth: 2 });
    f.git.assertCleanWorktree = () => { throw new Error("must not run"); };
    const result = await handoffTaskEpisode("PRIMECLAW-10.38", "continue", f.ctx, f.deps);
    assert.equal(result.admitted, true);
    assert.equal(f.calls.filter(([kind]) => kind === "handoff").length, 1);
    assert.equal(f.calls.some(([kind]) => kind === "clean"), false);
  });
});

test("branch-local handoff rejects a foreign task or session identity", async (t) => {
  for (const foreign of ["task", "session"]) await t.test(foreign, async () => {
    const f = branchLocalHandoffHarness({ list: (_count, session) => [{ ...session, ...(foreign === "session" ? { cwd: "/foreign" } : {}) }] });
    const initial = activeTaskRecord(f);
    f.ownership.write(f.root, initial);
    await assert.rejects(handoffTaskEpisode(foreign === "task" ? "PRIMECLAW-99" : initial.taskId, "continue", f.ctx, f.deps),
      foreign === "task" ? /conflicts on taskId/ : /not rooted at the owned worktree/);
    assert.equal(f.calls.some(([kind]) => kind === "handoff"), false);
  });
});

test("ownership parser requires active durable bindings and discards legacy cleanupHead", () => {
  assert.throws(() => parseEpisodeOwnership({ version: 1, status: "active", engine: "orca" }), /unsupported shape/);
  const f = harness();
  const record = activeTaskRecord(f, { cleanupHead: "b".repeat(40) });
  assert.equal(Object.hasOwn(record, "cleanupHead"), false);
  assert.throws(() => parseEpisodeOwnership({ ...record, cleanupHead: "not-a-head" }), /unsupported shape/);
});

test("bundle bytes are bound before any ownership or external mutation", async () => {
  const f = harness();
  const folder = join(f.root, ".ralph", "plans", "future", "alpha");
  writeFileSync(join(folder, "SPECIFICATION.md"), "changed after grandfathering");
  await assert.rejects(createSpecEpisode(LOCATION, "tool", f.ctx, f.deps), /changed after grandfathering/);
  assert.deepEqual(f.calls, [["close"]]); assert.equal(f.record, null);
});

test("standalone retained create captures the current ready bundle digest, not an entry-time receipt", async () => {
  const f = harness();
  const folder = join(f.root, LOCATION);
  const before = bundleContentDigest(folder);
  writeFileSync(join(folder, "EXECUTION_PLAN.md"), "Implement the revised living alpha plan within retained scope.");
  const current = bundleContentDigest(folder);
  assert.notEqual(current, before);
  const result = await createSpecEpisode(LOCATION, "standalone", f.ctx, f.deps);
  assert.equal(result.bundleDigest, current);
  assert.equal(f.record.bundleDigest, current);
  assert.equal(result.reused, false);
  assert.equal(f.calls.filter((call) => call[0] === "auto-run").length, 1);
});

test("retained create rejects missing, empty, placeholder and symlinked implementation plans before mutation", async () => {
  for (const value of [null, "", "   \n", "# Implementation Plan\nTODO"]) {
    const f = harness();
    const plan = join(f.root, LOCATION, "EXECUTION_PLAN.md");
    if (value === null) unlinkSync(plan); else writeFileSync(plan, value);
    await assert.rejects(createSpecEpisode(LOCATION, "invalid", f.ctx, f.deps), /readable meaningful implementation plan/);
    assert.equal(f.record, null); assert.deepEqual(f.calls, [["close"]]);
  }
  const f = harness(); const plan = join(f.root, LOCATION, "EXECUTION_PLAN.md");
  unlinkSync(plan); const target = join(f.root, "outside-plan.md"); writeFileSync(target, "Implement another source"); symlinkSync(target, plan);
  await assert.rejects(createSpecEpisode(LOCATION, "symlink", f.ctx, f.deps), /readable meaningful implementation plan/);
  assert.equal(f.record, null);
});

test("retained create keeps plan digest integrity through capture, promotion and post-copy checks", async () => {
  for (const engine of ["orca", "local"]) {
    const f = harness({ unavailable: engine === "local" });
    const original = f.filesystem.promoteBundle;
    f.filesystem.promoteBundle = (...args) => {
      const expected = args[3]; assert.match(expected, /^[0-9a-f]{64}$/);
      assert.equal(expected, bundleContentDigest(join(f.root, LOCATION)));
      original(...args);
      writeFileSync(join(f.root, LOCATION, "EXECUTION_PLAN.md"), "Plan changed during copy.");
    };
    await assert.rejects(createSpecEpisode(LOCATION, "mutating-copy", f.ctx, f.deps), /bundle changed after .* Episode promotion/);
    assert.equal(f.record.status, "uncertain"); assert.equal(f.record.engine, engine);
    assert.equal(f.calls.some((call) => ["auto-create", "auto-run", "fresh", "execute"].includes(call[0])), false);
  }
});

test("active replay refuses a different explicit stable host before source lookup or assignment", async () => {
  const f0 = harness(); const active = await createRetained(f0);
  const f = harness({ record: { ...active, reused: undefined } });
  rmSync(join(f.root, LOCATION), { recursive: true });
  await assert.rejects(createSpecEpisode(LOCATION, "replay-host", f.ctx, f.deps, { host: "id:123e4567-e89b-12d3-a456-426614174000" }), /does not match.*placement/);
  assert.deepEqual(f.calls, [["close"]]);
  assert.equal(f.record.operationId, active.operationId);
});

test("uncertain local publication preserves allocated durable session identity", async () => {
  const f = harness({ unavailable: true });
  f.publisher.createFresh = async (args) => {
    await args.onAllocated?.({ sessionId: "allocated", sessionFile: join(f.root, "allocated.jsonl") });
    throw new EpisodeStateUncertainError("publication uncertain");
  };
  await assert.rejects(createRetained(f), /publication uncertain/);
  assert.equal(f.record.status, "uncertain"); assert.equal(f.record.episodeId, "allocated");
  assert.equal(f.record.episodeSessionFile, join(f.root, "allocated.jsonl"));
  assert.equal(f.calls.some((call) => call[0] === "execute"), false);
});

test("Orca binding requires positive visible provider readiness", async () => {
  const f = harness({ screen: { source: "screen-unavailable", text: "starting" } });
  await assert.rejects(createRetained(f), /Timed out binding/);
  assert.equal(f.record.status, "uncertain"); assert.equal(f.calls.some((call) => call[0] === "auto-remove"), false);
});

test("CLI Orca adapter encodes background provider launch without activate", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-orca-cli-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const commands = [];
  const runner = (args) => {
    commands.push(args);
    const key = args.slice(0, 2).join(" ");
    if (key === "project setups") return JSON.stringify({ ok: true, result: { setups: [{ id: "setup", projectId: "project", hostId: "local", path: root, displayName: "repo", setupState: "ready" }] } });
    if (key === "worktree create") return JSON.stringify({ ok: true, result: { worktree: { id: "repo::/wt", identity: { key: "wt2:local:one" }, path: "/wt", branch: "refs/heads/generated", head: "base", projectHostSetupId: "setup" } } });
    if (key === "automations create") return JSON.stringify({ ok: true, result: { automation: { id: "auto" } } });
    if (key === "automations run") return JSON.stringify({ ok: true, result: { run: { id: "run" } } });
    if (key === "automations remove") return JSON.stringify({ ok: true, result: {} });
    if (key === "terminal list") return JSON.stringify({ ok: true, result: {
      terminals: [{ handle: "term", worktreeId: "repo::/wt", worktreePath: "/wt", connected: true, writable: true, agentIdentity: "prime-agent", tabId: "tab", leafId: "leaf" }],
      visualLayouts: [{ worktreeId: "repo::/wt", root: { tabs: [{ panes: { handle: "term" } }] } }],
    } });
    if (key === "terminal read") return JSON.stringify({ ok: true, result: { terminal: { source: "screen", tail: ["← manage model"] } } });
    throw new Error(`unexpected ${args}`);
  };
  const adapter = new CliOrcaAdapter(runner); const setups = await adapter.listReadySetups(root);
  const wt = await adapter.createWorktree({ setup: setups[0], name: "episode", baseRef: "base" });
  const auto = await adapter.createLaunchAutomation({ worktreeId: wt.id, name: "launch", prompt: "execute" });
  await adapter.runAutomation(auto); await adapter.removeAutomation(auto);
  const terminals = await adapter.listTerminals(wt.id);
  assert.equal(terminals[0].visible, true); assert.equal(terminals[0].worktreePath, "/wt");
  assert.equal(terminals[0].tabId, "tab"); assert.equal(terminals[0].leafId, "leaf");
  assert.deepEqual(await adapter.readTerminalScreen("term"), { source: "screen", text: "← manage model" });
  const flattened = commands.flat(); assert.equal(flattened.includes("--activate"), false);
  const create = commands.find((args) => args[0] === "worktree"); assert.ok(create.includes("--no-parent")); assert.ok(create.includes("--project-host-setup"));
  const automation = commands.find((args) => args[0] === "automations" && args[1] === "create");
  assert.ok(automation.includes("prime-agent")); assert.ok(automation.includes("--reuse-session")); assert.ok(automation.includes("--disabled"));
});


test("CLI setup inventory stops at supported local project setups", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-orca-inventory-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const commands = [];
  const adapter = new CliOrcaAdapter((args) => {
    commands.push(args);
    if (args[0] === "project" && args[1] === "setups") return JSON.stringify({ ok: true, result: { setups: [{ id: "local", projectId: "project", path: root, setupState: "missing" }] } });
    throw new Error(`unexpected unsupported inventory call ${args}`);
  });
  assert.deepEqual(await adapter.listReadySetups(root), []);
  assert.equal(commands.length, 1);
  assert.deepEqual(commands[0].slice(0, 2), ["project", "setups"]);
});


test("CLI setup inventory matches only existing repository directories through canonical aliases", async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-orca-paths-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "repository"), alias = join(base, "repository-alias");
  const other = join(base, "other"), wrongAlias = join(base, "wrong-alias");
  const missing = join(base, "missing"), dangling = join(base, "dangling"), file = join(base, "file");
  mkdirSync(root); mkdirSync(other); symlinkSync(root, alias, "dir");
  symlinkSync(other, wrongAlias, "dir"); symlinkSync(missing, dangling, "dir"); writeFileSync(file, "not a directory");
  const id = "123e4567-e89b-12d3-a456-426614174000";
  const row = { id, projectId: "project", path: root, setupState: "ready" };
  let rows = [row];
  const adapter = new CliOrcaAdapter((args) => {
    assert.deepEqual(args, ["project", "setups", "--json"]);
    return JSON.stringify({ ok: true, result: { setups: rows } });
  });
  const ctx = { hasUI: false };
  for (const inventoryPath of [root, alias]) {
    rows = [{ ...row, path: inventoryPath }];
    for (const requestedPath of [root, alias]) {
      const ready = await adapter.listReadySetups(requestedPath);
      assert.equal(ready.length, 1);
      assert.equal(ready[0].id, id);
      assert.equal(ready[0].path, inventoryPath, "keep the raw saved setup path");
      assert.equal(ready[0].hostId, "local");
      assert.deepEqual(await resolveTaskEpisodePlacement(requestedPath, `id:${id}`, ctx, { orca: adapter }), {
        engine: "orca", projectSetupId: id,
      });
      await assert.rejects(resolveTaskEpisodePlacement(requestedPath, "id:123e4567-e89b-12d3-a456-426614174001", ctx, { orca: adapter }), /No ready.*matches/);
    }
  }
  for (const path of [other, wrongAlias, missing, dangling, file]) {
    rows = [{ ...row, path }];
    assert.deepEqual(await adapter.listReadySetups(root), [], `reject foreign/invalid inventory ${path}`);
    await assert.rejects(resolveTaskEpisodePlacement(root, undefined, ctx, { orca: adapter }), /No ready Orca/);
  }
  // Identical lexical spellings cannot make non-directories valid.
  for (const path of [missing, dangling, file]) {
    rows = [{ ...row, path }];
    assert.deepEqual(await adapter.listReadySetups(path), []);
    rows = [row];
    assert.deepEqual(await adapter.listReadySetups(path), []);
  }
  rows = [{ ...row, path: alias, setupState: "missing" }];
  assert.deepEqual(await adapter.listReadySetups(root), []);
  rows = [row, { ...row, id: "second", path: alias, projectId: "foreign-project" }];
  await assert.rejects(adapter.listReadySetups(root), /conflicting project identities/);
});

test("retained CLI inventory permits local fallback only for a missing executable", async () => {
  const missing = new CliOrcaAdapter(() => { const error = new Error("orca missing"); error.code = "ENOENT"; throw error; });
  await assert.rejects(missing.listReadySetups("/repo"), OrcaUnavailableError);
  for (const runner of [
    () => { throw new Error("Orca runtime is unavailable"); },
    () => "not json",
    () => JSON.stringify({ ok: false, error: "runtime denied" }),
  ]) {
    const adapter = new CliOrcaAdapter(runner);
    await assert.rejects(adapter.listReadySetups("/repo"), (error) => !(error instanceof OrcaUnavailableError));
    const f = harness(); f.deps.orca = adapter;
    await assert.rejects(createSpecEpisode(LOCATION, "inventory-error", f.ctx, f.deps));
    assert.equal(f.record, null);
    assert.equal(f.calls.some((call) => ["local-create", "fresh", "execute"].includes(call[0])), false);
  }
});


// Real code/task DAGs and a disposable bare remote; only session transport is faked.
function independentStatusFixture(t) {
  const backlog = process.platform === "linux" && existsSync("/usr/local/bin/backlog")
    ? "/usr/local/bin/backlog"
    : fileURLToPath(new URL("../deps/backlog/dist/backlog", import.meta.url));
  if (!existsSync(backlog)) { t.skip("managed backlog executable unavailable"); return null; }
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-independent-status-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "repo"), remote = join(dir, "remote.git");
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  execFileSync("git", ["init", "-q", "--bare", remote]);
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  git(root, "config", "user.name", "Prime Claw Test");
  git(root, "config", "user.email", "prime-claw@example.invalid");
  mkdirSync(join(root, ".agents", "skills", "execute"), { recursive: true });
  writeFileSync(join(root, ".agents", "skills", "execute", "SKILL.md"), "---\nname: execute\n---\nImplement the exact task.\n");
  writeFileSync(join(root, "staged.txt"), "baseline staged file\n");
  writeFileSync(join(root, "code.txt"), "baseline code\n");
  mkdirSync(join(root, ".prime-claw"));
  writeFileSync(join(root, ".prime-claw", "ownership.json"), `${JSON.stringify({ schemaVersion: 1, owners: {} }, null, 2)}\n`);
  git(root, "add", "."); git(root, "commit", "-qm", "code baseline");
  git(root, "remote", "add", "origin", remote); git(root, "push", "-qu", "origin", "main");
  const processRunner = new ProcessCommandRunner();
  const runner = { run(command, args, options) { return processRunner.run(command === "backlog" ? backlog : command, args, options); } };
  const prepared = prepareTaskHistoryWorkspace({ primaryRoot: root, runner });
  assert.equal(prepared.status, "prepared");
  const store = prepared.storeDir;
  git(store, "config", "user.name", "Prime Claw Test");
  git(store, "config", "user.email", "prime-claw@example.invalid");
  runner.run("backlog", ["task", "create", "Independent status regression", "--status", "In Planning",
    "--description", "Publish only the selected task without changing parent code",
    "--plan", "1. Create the bounded resource.\n2. Verify exact identity.", "--plain"], { cwd: root });
  const taskId = JSON.parse(runner.run("backlog", ["task", "list", "--json"], { cwd: root }).stdout).tasks[0].id;
  const view = () => JSON.parse(runner.run("backlog", ["task", "view", "--json", "--", taskId], { cwd: root }).stdout).task;
  const task = view();
  git(store, "add", "."); git(store, "commit", "-qm", "plan selected task");
  git(store, "push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
  git(root, "add", ".gitignore"); git(root, "commit", "-qm", "ignore independent task history"); git(root, "push", "-q");
  const records = new Map(), events = [];
  const ownership = {
    read(_root, owner) { return owner ? records.get(owner) ?? null : [...records.values()][0] ?? null; },
    write(_root, value) {
      writeEpisodeOwnership(root, value);
      records.set(value.ownerSessionId, structuredClone(value)); events.push(["ownership", value.status]);
    },
    removeTask() { events.push(["cleanup"]); throw new Error("unexpected ownership cleanup"); },
  };
  const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
    getSessionId: () => "independent-status-owner", getSessionFile: () => join(dir, "owner.jsonl"), getHeader: () => ({ rlmDepth: 0 }),
  } };
  const taskResolver = (cwd, id) => resolveBacklogTask(cwd, id, runner);
  const admissionGit = new CliTaskEpisodeAdmissionGit();
  const dependencies = { admissionGit, admissionRunner: runner, taskResolver, ownership,
    reservationOperationId: "status-regression-operation", now: () => "2026-11-03T19:00:00.000Z" };
  const statusOptions = { taskId, projectRoot: root, taskPath: task.path, status: "In Progress",
    expectedProvider: "backlog",
    message: `admit ${taskId}`, runner, git: admissionGit, resolveTask: taskResolver };
  const remoteHead = (ref) => git(root, "ls-remote", "--refs", "origin", ref).split(/\s+/)[0];
  const codeSnapshot = () => ({
    head: git(root, "rev-parse", "HEAD"), branch: git(root, "symbolic-ref", "--short", "HEAD"),
    upstream: git(root, "rev-parse", "@{upstream}"), remoteMain: remoteHead("refs/heads/main"),
    // Recovery may update its own tracked binding; unrelated code must remain byte-for-byte unchanged.
    status: git(root, "status", "--porcelain=v1", "--untracked-files=all", "--", ".", ":(exclude).prime-claw/ownership.json"),
    index: git(root, "ls-files", "--stage"),
    staged: git(root, "diff", "--cached", "--binary", "--", ".", ":(exclude).prime-claw/ownership.json"),
    unstaged: git(root, "diff", "--binary", "--", ".", ":(exclude).prime-claw/ownership.json"),
    untracked: existsSync(join(root, "scratch.txt")) ? readFileSync(join(root, "scratch.txt"), "utf8") : null,
  });
  const dirtyCode = () => {
    writeFileSync(join(root, "staged.txt"), "unrelated staged code\n"); git(root, "add", "staged.txt");
    writeFileSync(join(root, "code.txt"), "unrelated unstaged code\n");
    writeFileSync(join(root, "scratch.txt"), "unrelated untracked code\n");
  };
  const divergeCode = () => {
    const base = git(root, "rev-parse", "HEAD");
    git(root, "commit", "--allow-empty", "-qm", "unpublished local code");
    const remoteAdvance = git(root, "commit-tree", `${base}^{tree}`, "-p", base, "-m", "independent remote code");
    git(root, "push", "-q", "origin", `${remoteAdvance}:refs/heads/main`); git(root, "fetch", "-q", "origin", "main");
    assert.equal(git(root, "rev-list", "--left-right", "--count", "HEAD...@{upstream}"), "1\t1");
  };
  const taskCommitPaths = (ref = "HEAD") => git(store, "diff-tree", "--no-commit-id", "--name-only", "-r", ref).split(/\r?\n/);
  const diskRecord = () => JSON.parse(readFileSync(join(root, ".prime-claw", "ownership.json"), "utf8")).owners["independent-status-owner"] ?? null;
  return { root, dir, store, task, taskId, git, runner, view, events, ownership, ctx, dependencies, statusOptions,
    remoteHead, codeSnapshot, dirtyCode, divergeCode, taskCommitPaths, diskRecord, get record() { return records.get("independent-status-owner") ?? null; } };
}

test("independent Backlog status publication preserves unrelated staged, unstaged, untracked and divergent parent code", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  f.divergeCode(); f.dirtyCode();
  const before = f.codeSnapshot(), taskBefore = f.git(f.store, "rev-parse", "HEAD");
  // Integration-target observations belong to admission, not task-only publication.
  const publicationGit = Object.create(f.statusOptions.git);
  for (const method of ["branch", "operationInProgress", "trackedStatus", "upstreamHead"]) {
    publicationGit[method] = () => { throw new Error(`task-only publication called code admission ${method}`); };
  }
  const result = await commitConversationTaskStatus({ ...f.statusOptions,
    git: publicationGit,
  });
  assert.equal(result.commit, before.head);
  assert.equal(result.taskHistory.status, "published");
  assert.equal(result.selection.status, "In Progress");
  assert.equal(result.taskHistory.publishedHead, f.remoteHead(TASK_HISTORY_REF));
  assert.notEqual(result.taskHistory.publishedHead, taskBefore);
  assert.deepEqual(f.taskCommitPaths(), [f.task.path.replace(/^\.backlog\//, "")]);
  assert.equal(f.git(f.store, "status", "--porcelain"), "");
  assert.deepEqual(f.codeSnapshot(), before, "publication must not stage, commit, reset, stash, clean or push parent code");
  assert.equal(f.record, null, "status publication alone does not reserve an Episode");
  assert.equal(f.diskRecord(), null);
});

test("independent Backlog admission leaves dirty and divergent code suitability to editable policy", async (t) => {
  for (const scenario of ["dirty", "divergent"]) await t.test(scenario, async (t) => {
    const f = independentStatusFixture(t); if (!f) return;
    if (scenario === "dirty") f.dirtyCode(); else f.divergeCode();
    const before = f.codeSnapshot(), taskBefore = f.git(f.store, "rev-parse", "HEAD");
    let allocations = 0;
    await assert.rejects(createTaskEpisode(f.taskId, "unsuitable-code", f.ctx, {
      ...f.dependencies, allocateTaskEpisode: async () => { allocations += 1; throw new Error("observed requested allocation"); },
    }, { engine: "local" }), /observed requested allocation/);
    assert.equal(f.view().status, "In Progress");
    assert.equal(f.record.status, "provisioning");
    assert.equal(allocations, 1);
    assert.deepEqual(f.codeSnapshot(), before);
    assert.equal(f.git(f.store, "rev-list", "--count", `${taskBefore}..HEAD`), "1", "one requested native admission; no exception-chosen rollback");
    assert.equal(f.git(f.store, "rev-parse", "HEAD"), f.remoteHead(TASK_HISTORY_REF));
    assert.deepEqual(f.taskCommitPaths(), [f.task.path.replace(/^\.backlog\//, "")]);
  });
});

test("independent Backlog admission preserves a concurrent published code advance without frozen-base approval", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  const base = f.git(f.root, "rev-parse", "HEAD"), taskBefore = f.git(f.store, "rev-parse", "HEAD");
  const run = f.runner.run.bind(f.runner);
  let changedBase, allocations = 0;
  f.runner.run = (command, args, options) => {
    if (!changedBase && command === "git" && args.includes("ls-files") && args.includes("--error-unmatch") && args.at(-1) === f.task.path) {
      // A concurrent actor moves and publishes the integration branch after the
      // caller's last pre-publication check but before the publisher captures HEAD.
      f.git(f.root, "commit", "--allow-empty", "-qm", "concurrent published code base");
      f.git(f.root, "push", "-q");
      changedBase = f.git(f.root, "rev-parse", "HEAD");
    }
    return run(command, args, options);
  };
  await assert.rejects(createTaskEpisode(f.taskId, "changed-code-base", f.ctx, {
    ...f.dependencies, allocateTaskEpisode: async () => { allocations += 1; throw new Error("observed requested allocation"); },
  }, { engine: "local" }), /observed requested allocation/);
  assert.ok(changedBase); assert.notEqual(changedBase, base);
  assert.equal(f.git(f.root, "rev-parse", "HEAD"), changedBase, "do not repair the concurrent actor's code commit");
  assert.equal(f.remoteHead("refs/heads/main"), changedBase);
  assert.equal(f.view().status, "In Progress");
  assert.equal(f.record.status, "provisioning"); assert.deepEqual(f.diskRecord(), f.record);
  assert.equal(f.record.baseRef, changedBase);
  assert.equal(allocations, 1);
  assert.equal(f.git(f.store, "rev-list", "--count", `${taskBefore}..HEAD`), "1");
  assert.equal(f.git(f.store, "rev-parse", "HEAD"), f.remoteHead(TASK_HISTORY_REF));
  assert.deepEqual(f.taskCommitPaths(), [f.task.path.replace(/^\.backlog\//, "")]);
});

test("independent Backlog admission never pushes another actor's local code or chooses rollback", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  const before = f.codeSnapshot(), taskBefore = f.git(f.store, "rev-parse", "HEAD");
  const publications = [];
  let actorSnapshot, codePushes = 0, allocations = 0;
  const realPush = f.dependencies.admissionGit.push.bind(f.dependencies.admissionGit);
  f.dependencies.admissionGit.push = (root) => { codePushes += 1; return realPush(root); };
  const run = f.runner.run.bind(f.runner);
  f.runner.run = (command, args, options) => {
    const result = run(command, args, options);
    if (!actorSnapshot && command === "git" && args.includes("push") && args.at(-1)?.endsWith(`:${TASK_HISTORY_REF}`)) {
      assert.equal(result.status, 0);
      publications.push({ status: f.view().status, head: f.remoteHead(TASK_HISTORY_REF) });
      writeFileSync(join(f.root, "code.txt"), "concurrent actor's unpublished code\n");
      f.git(f.root, "add", "code.txt");
      f.git(f.root, "commit", "-qm", "concurrent actor's local code commit");
      actorSnapshot = f.codeSnapshot();
      assert.notEqual(actorSnapshot.head, before.head);
      assert.equal(actorSnapshot.remoteMain, before.remoteMain);
    }
    return result;
  };
  await assert.rejects(createTaskEpisode(f.taskId, "head-drift-rollback", f.ctx, {
    ...f.dependencies,
    allocateTaskEpisode: async () => { allocations += 1; throw new Error("observed requested allocation"); },
  }, { engine: "local" }), /observed requested allocation/);
  assert.ok(actorSnapshot, "exercise the concurrent code advance after exact task publication");
  assert.deepEqual(publications.map(publication => publication.status), ["In Progress"]);
  assert.equal(f.view().status, "In Progress");
  assert.equal(codePushes, 0, "independent rollback must never attempt a parent-code push");
  assert.equal(f.remoteHead("refs/heads/main"), before.remoteMain, "the actor's code must remain unpublished");
  assert.equal(f.git(f.root, "rev-parse", "HEAD"), actorSnapshot.head, "preserve the actor's local code commit");
  assert.deepEqual(f.codeSnapshot(), actorSnapshot, "task rollback must not repair or publish the actor's code");
  assert.equal(allocations, 1);
  assert.equal(f.record.status, "provisioning"); assert.deepEqual(f.diskRecord(), f.record);
  assert.equal(f.git(f.store, "rev-list", "--count", `${taskBefore}..HEAD`), "1");
  assert.equal(f.git(f.store, "rev-parse", "HEAD"), publications[0].head);
  assert.equal(f.remoteHead(TASK_HISTORY_REF), publications[0].head);
  for (const ref of ["HEAD"]) {
    assert.deepEqual(f.taskCommitPaths(ref), [f.task.path.replace(/^\.backlog\//, "")]);
  }
  assert.equal(f.git(f.store, "status", "--porcelain"), "");
});

test("session binding failure retains uncertain resources and permits owner-requested task-only Blocked publication despite parent code changes", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  const base = f.git(f.root, "rev-parse", "HEAD"), taskBefore = f.git(f.store, "rev-parse", "HEAD");
  let beforeRecovery, allocatedRecord, allocatedSession, starts = 0, assignments = 0, cleanups = 0;
  const publisher = {
    async createFresh(options) {
      starts += 1;
      assert.equal(f.view().status, "In Progress");
      assert.equal(f.record.status, "provisioning");
      assert.equal(f.git(f.root, "ls-files", "--", ".prime-claw/ownership.json"), ".prime-claw/ownership.json");
      assert.equal(f.git(f.root, "status", "--porcelain"), "M .prime-claw/ownership.json", "ownership writes alone dirty the tracked parent before session binding");
      assert.deepEqual(f.diskRecord(), f.record);
      assert.ok(existsSync(join(options.worktree, ".backlog", ".git")));
      allocatedSession = { sessionId: "uncertain-session", sessionFile: join(f.dir, "uncertain.jsonl") };
      writeFileSync(allocatedSession.sessionFile, "{}\n");
      await options.onAllocated(allocatedSession);
      allocatedRecord = structuredClone(f.record);
      // A second actor changes main after allocation, before recovery publication.
      const remoteAdvance = f.git(f.root, "commit-tree", `${base}^{tree}`, "-p", base, "-m", "concurrent remote advance");
      f.git(f.root, "push", "-q", "origin", `${remoteAdvance}:refs/heads/main`); f.git(f.root, "fetch", "-q", "origin", "main");
      f.dirtyCode(); beforeRecovery = f.codeSnapshot();
      throw new EpisodeStateUncertainError("session binding outcome unknown");
    },
    async deliverExecute() { assignments += 1; },
    async kill() { cleanups += 1; }, async deleteSaved() { cleanups += 1; },
    close() {},
  };
  const dependencies = { ...f.dependencies, publisher };
  await assert.rejects(createTaskEpisode(f.taskId, "binding-failure", f.ctx, dependencies, { engine: "local" }),
    /requested LLM provider .*; initial execute was not sent\. session binding outcome unknown/);
  assert.equal(f.view().status, "In Progress", "an allocation exception must not choose a second native status");
  const taskAfterAdmission = f.git(f.store, "rev-parse", "HEAD");
  const admissionEvidence = structuredClone(f.record.taskEvidence);
  assert.equal(admissionEvidence.kind, "backlog-git");
  assert.equal(admissionEvidence.commit, taskAfterAdmission);
  const blocked = await commitConversationTaskStatus({ ...f.statusOptions, status: "Blocked", note: "Owner-requested blocker: session binding outcome unknown", message: "record actual blocker" });
  assert.equal(blocked.taskHistory.status, "published");
  assert.equal(f.view().status, "Blocked");
  assert.match(f.view().implementationNotes, /session binding outcome unknown/);
  assert.equal(f.record.status, "uncertain");
  assert.equal(f.record.operationId, allocatedRecord.operationId);
  assert.equal(f.record.baseRef, base);
  for (const key of ["worktree", "branch", "head", "episodeId", "episodeSessionFile"]) assert.equal(f.record[key], allocatedRecord[key]);
  assert.equal(f.record.providerRevision, taskAfterAdmission);
  assert.notEqual(f.record.providerRevision, f.remoteHead(TASK_HISTORY_REF));
  assert.deepEqual(f.record.taskEvidence, admissionEvidence, "owner publication alone does not silently advance runtime observations");
  assert.deepEqual(f.diskRecord(), f.record, "retain the exact uncertain binding and truthful Blocked publication on disk");
  assert.equal(f.git(f.root, "status", "--porcelain", "--", ".prime-claw/ownership.json"), "M .prime-claw/ownership.json");
  assert.ok(existsSync(f.record.worktree)); assert.ok(existsSync(allocatedSession.sessionFile));
  assert.equal(f.git(f.root, "rev-parse", f.record.branch), base);
  assert.deepEqual(f.codeSnapshot(), beforeRecovery);
  assert.equal(f.git(f.store, "rev-list", "--count", `${taskBefore}..HEAD`), "2");
  assert.deepEqual(f.taskCommitPaths(), [f.task.path.replace(/^\.backlog\//, "")]);
  assert.deepEqual(f.taskCommitPaths("HEAD^"), [f.task.path.replace(/^\.backlog\//, "")]);
  const uncertain = structuredClone(f.record), taskHead = f.git(f.store, "rev-parse", "HEAD");
  await assert.rejects(createTaskEpisode(f.taskId, "no-fresh-retry", f.ctx, dependencies, { engine: "local" }), /Non-terminal Episode ownership already exists/);
  await assert.rejects(allocateReservedTaskEpisode(f.taskId, f.ctx, dependencies), /ownership is uncertain/);
  assert.deepEqual(f.record, uncertain);
  assert.equal(f.git(f.store, "rev-parse", "HEAD"), taskHead);
  assert.equal(starts, 1); assert.equal(assignments, 0); assert.equal(cleanups, 0);
  assert.equal(f.events.some(([kind]) => kind === "cleanup"), false);
});

test("task Episode startup times out after allocating a real worktree", async (t) => {
  await t.test("recovers the exact operation and observes the active binding without replay", (t) => failedTaskStartupFixture(t, false));
  await t.test("retires the exact unbound allocation before a fresh startup", (t) => failedTaskStartupFixture(t, true));
  await t.test("retires only the quiescent unbound allocation with candidate launch outcome unknown",
    (t) => failedTaskStartupFixture(t, true, { cleanupOnly: true }));
});

async function failedTaskStartupFixture(t, retire, { cleanupOnly = false } = {}) {
  const f = independentStatusFixture(t); if (!f) return;
  const baseRef = f.git(f.root, "rev-parse", "HEAD");
  const foreignPath = join(f.dir, "foreign-episode");
  f.git(f.root, "worktree", "add", "-qb", "episode/foreign", foreignPath, baseRef);
  const foreign = taskReservation({ ownerSessionId: "foreign-owner", taskId: "PRIMECLAW-99",
    operationId: "foreign-operation", worktree: foreignPath, branch: "episode/foreign", baseRef, head: baseRef });
  f.ownership.write(f.root, foreign);
  const placement = { ...setup(), path: f.root };
  const native = { sessions: [{ sessionId: "foreign-session", cwd: foreignPath }], terminals: [], launches: [], assignments: [], startup: [] };
  let worktree, allocations = 0;
  const orca = {
    async listReadySetups() { return [placement]; },
    async createWorktree({ setup, name, baseRef: head }) {
      allocations++;
      assert.equal(setup.id, placement.id);
      assert.equal(head, baseRef);
      const path = join(f.dir, name), branch = `episode/${name}`;
      f.git(f.root, "worktree", "add", "-qb", branch, path, head);
      return worktree = { id: `setup-local::${path}`, identity: `wt2:local:${name}`, path, branch,
        head: f.git(path, "rev-parse", "HEAD"), projectSetupId: placement.id };
    },
    async showWorktree(id) { assert.equal(id, worktree.id); return worktree; },
    async launchTaskTerminal(launch) {
      assert.equal(launch.worktreeId, worktree.id);
      assert.deepEqual(launch.model, f.ctx.model);
      assert.equal(Object.hasOwn(launch, "prompt"), false);
      native.launches.push(launch);
      if (native.launches.length === 1) {
        if (cleanupOnly) throw new OrcaMutationUncertainError("candidate launch", "lost reply");
        return "timed-out-terminal";
      }
      native.startup.push("launch");
      const sessionFile = join(f.dir, "recovered-session.jsonl");
      writeFileSync(sessionFile, JSON.stringify({ type: "session", id: "recovered-session", cwd: worktree.path }) + "\n");
      native.sessions.push({ sessionId: "recovered-session", activeSessionId: "recovered-route", sessionFile, cwd: worktree.path });
      native.terminals.push({ handle: "recovered-terminal", worktreeId: worktree.id, worktreePath: worktree.path,
        agentIdentity: "prime-agent", visible: true, connected: true, writable: true, tabId: "tab", leafId: "leaf" });
      return "recovered-terminal";
    },
    async listTerminals(id) { assert.equal(id, worktree.id); return native.terminals; },
    async readTerminalScreen(handle) { assert.equal(handle, "recovered-terminal"); return { source: "screen", text: "← manage" }; },
  };
  const publisher = {
    async list() { return native.sessions; },
    async createFresh() { assert.fail("Orca, not the publisher, is responsible for initial launch"); },
    async deliverExecute(route, prompt) {
      assert.equal(route, "recovered-route");
      native.startup.push("execute");
      native.assignments.push(prompt);
      appendFileSync(native.sessions.find((session) => session.activeSessionId === route).sessionFile,
        JSON.stringify({ type: "message", message: { role: "user", content: prompt } }) + "\n");
    },
    async getState(route) {
      assert.equal(route, "recovered-route");
      native.startup.push("get-state");
      return { ...native.sessions.find((session) => session.activeSessionId === route), model: { provider: "test" } };
    },
    async getMessages(route) {
      assert.equal(route, "recovered-route");
      return [{ role: "user", content: native.assignments[0] }];
    },
    async reopen() { assert.fail("there is no matching session to reopen"); },
    close() {},
  };
  const dependencies = { ...f.dependencies, orca, publisher, bindingAttempts: 1, wait: async () => {} };
  // The candidate never becomes visible. In the cleanup-only case even its launch acknowledgement is lost.
  const failure = cleanupOnly ? /lost reply/ : /did not expose a bindable Episode on requested LLM provider test/;
  await assert.rejects(createTaskEpisode(f.taskId, "failed-start", f.ctx, dependencies,
    { engine: "orca", projectSetupId: placement.id }), failure);
  const failed = f.diskRecord();
  assert.deepEqual(failed, f.record);
  assert.equal(failed.ownerSessionId, f.ctx.sessionManager.getSessionId());
  assert.equal(failed.taskId, f.taskId);
  assert.equal(failed.operationId, "status-regression-operation");
  assert.deepEqual([failed.worktree, failed.branch, failed.baseRef, failed.head, failed.worktreeId, failed.worktreeIdentity],
    [worktree.path, worktree.branch, baseRef, baseRef, worktree.id, worktree.identity]);
  assert.equal(f.git(failed.worktree, "rev-parse", "HEAD"), baseRef);
  assert.equal(f.git(failed.worktree, "branch", "--show-current"), failed.branch);
  assert.equal(failed.status, "uncertain");
  assert.match(failed.uncertaintyReason, failure);
  assert.equal(failed.terminalHandle, cleanupOnly ? undefined : "timed-out-terminal");
  assert.equal(failed.launchAutomationId, undefined);
  assert.equal(failed.launchRunId, undefined);
  assert.equal(failed.episodeId, undefined);
  assert.equal(failed.episodeSessionFile, undefined);
  assert.equal(failed.episodeActiveSessionId, undefined);
  assert.equal(native.sessions.some((session) => session.cwd === failed.worktree), false);
  assert.deepEqual(native.terminals, []);

  await assert.rejects(createTaskEpisode(f.taskId, "bind-missing", f.ctx, dependencies,
    { operationId: failed.operationId, sessionId: "missing-session" }), /session binding is unavailable/);
  assert.deepEqual(f.diskRecord(), failed);
  assert.equal(native.launches.length, 1);
  assert.deepEqual(native.assignments, []);
  await assert.rejects(createTaskEpisode(f.taskId, "wrong-operation", f.ctx, dependencies,
    { operationId: foreign.operationId }), /does not match the owned operation/);
  assert.deepEqual(f.diskRecord(), failed);
  assert.equal(native.launches.length, 1);

  const originalIdentity = worktree.identity;
  worktree.identity = "wt2:local:changed";
  await assert.rejects(createTaskEpisode(f.taskId, "changed-worktree", f.ctx, dependencies,
    { operationId: failed.operationId }), /does not match the exact owned resource/);
  worktree.identity = originalIdentity;
  assert.deepEqual(f.diskRecord(), failed);
  assert.equal(native.launches.length, 1);

  // Cleanup relies on current native absence, not certainty about the failed startup.
  const freshOperation = "fresh-fixture-operation";
  if (retire) {
    let removeError;
    let removedWorktrees = 0;
    const cleanupRunner = { run(command, args, options) {
      if (command !== "orca") return f.runner.run(command, args, options);
      assert.equal(args.at(-1), "--json");
      assert.ok(args.includes(`id:${failed.worktreeId}`));
      const reply = (result) => ({ status: 0, stdout: JSON.stringify({ ok: true, result }), stderr: "" });
      if (args[0] === "terminal" && args[1] === "list") return reply({ terminals: native.terminals });
      assert.equal(args[0], "worktree");
      if (args[1] === "show") {
        return worktree ? reply({ worktree: { ...worktree, identity: { key: worktree.identity }, projectHostSetupId: placement.id } })
          : { status: 1, stdout: JSON.stringify({ ok: false, error: { code: "selector_not_found" } }), stderr: "" };
      }
      assert.deepEqual(args, ["worktree", "rm", "--worktree", `id:${failed.worktreeId}`, "--json"]);
      if (removeError) return { status: 1, stdout: JSON.stringify({ ok: false, error: { code: "fixture_failure", message: removeError } }), stderr: "" };
      f.git(f.root, "worktree", "remove", "--", worktree.path);
      worktree = undefined;
      removedWorktrees++;
      return reply({});
    } };
    const cleanup = new CliTaskEpisodeCleanupAdapter(f.root, baseRef, { sessions: publisher, runner: cleanupRunner });
    const finalize = () => finalizeTaskEpisodeCleanup(f.taskId, baseRef, "abandoned", f.ctx, {
      cleanup, taskRunner: f.runner,
    });
    worktree.identity = "wt2:local:wrong-cleanup-target";
    await assert.rejects(finalize(), /foreign Orca worktree identity/);
    worktree.identity = originalIdentity;
    native.sessions.push({ sessionId: "unbound-saved-session", cwd: failed.worktree });
    await assert.rejects(finalize(), /unbound Prime Agent session/);
    native.sessions.pop();
    native.terminals.push({ handle: "unbound-terminal", worktreeId: failed.worktreeId });
    await assert.rejects(finalize(), /foreign Orca terminal/);
    native.terminals.pop();
    assert.equal(removedWorktrees, 0);
    assert.deepEqual(f.diskRecord(), failed);

    const taskBeforeCleanup = f.view();
    const taskHeadBeforeCleanup = f.remoteHead(TASK_HISTORY_REF);
    assert.ok(!(await publisher.list()).some((session) => session.cwd === failed.worktree));
    assert.deepEqual(await orca.listTerminals(failed.worktreeId), []);
    removeError = "fixture Orca worktree removal refused";
    await assert.rejects(finalize(), /fixture Orca worktree removal refused/);
    assert.deepEqual(f.diskRecord(), failed, "incomplete cleanup must retain the owner slot");
    assert.equal(removedWorktrees, 0);
    removeError = undefined;
    const result = await finalize();
    assert.equal(result.verified, true);
    assert.equal(f.diskRecord(), null);
    assert.equal(removedWorktrees, 1);
    assert.equal(existsSync(failed.worktree), false);
    assert.equal(f.git(f.root, "for-each-ref", "--format=%(refname)", `refs/heads/${failed.branch}`), "");
    assert.equal(f.git(f.root, "worktree", "list", "--porcelain").includes(failed.worktree), false);
    assert.deepEqual(native.assignments, []);
    assert.deepEqual(native.sessions, [{ sessionId: "foreign-session", cwd: foreignPath }]);
    if (cleanupOnly) {
      assert.equal(allocations, 1, "no fresh worktree allocation");
      assert.equal(native.launches.length, 1, "no new candidate terminal");
      assert.deepEqual(f.view(), taskBeforeCleanup, "no task mutation or retrospective launch claim");
      assert.equal(f.remoteHead(TASK_HISTORY_REF), taskHeadBeforeCleanup);
      const registry = JSON.parse(readFileSync(join(f.root, ".prime-claw", "ownership.json"), "utf8"));
      assert.deepEqual(registry.owners, { [foreign.ownerSessionId]: foreign });
      assert.equal(f.git(foreignPath, "rev-parse", "HEAD"), baseRef);
      assert.equal(f.git(foreignPath, "branch", "--show-current"), foreign.branch);
      return;
    }
  }
  const existingShell = { handle: "preexisting-shell", worktreeId: worktree?.id, worktreePath: worktree?.path,
    visible: true, connected: true, writable: true };
  if (!retire) native.terminals.push(existingShell);
  const recovered = await createTaskEpisode(f.taskId, retire ? "fresh-after-retirement" : "owner-selected-recovery", f.ctx,
    retire ? { ...dependencies, ownership: undefined, reservationOperationId: freshOperation } : dependencies,
    retire ? { engine: "orca", projectSetupId: placement.id } : { operationId: failed.operationId });
  const current = f.diskRecord();
  assert.equal(recovered.status, "active");
  for (const key of ["ownerSessionId", "taskId", "head", "baseRef"]) assert.equal(current[key], failed[key], key);
  for (const key of ["operationId", "worktreeId", "worktreeIdentity", "worktree", "branch"]) {
    if (retire) assert.notEqual(current[key], failed[key], key);
    else assert.equal(current[key], failed[key], key);
  }
  if (retire) assert.equal(current.operationId, freshOperation);
  assert.equal(native.launches[0].worktreeId, failed.worktreeId);
  assert.equal(current.episodeId, "recovered-session");
  assert.equal(current.episodeActiveSessionId, "recovered-route");
  assert.equal(current.terminalHandle, "recovered-terminal");
  const rows = readFileSync(current.episodeSessionFile, "utf8").trimEnd().split("\n").map(JSON.parse);
  assert.deepEqual(rows[0], { type: "session", id: current.episodeId, cwd: current.worktree });
  assert.equal(rows.length, 2);
  assert.equal(native.assignments.length, 1);
  assert.equal(rows[1].message.content, native.assignments[0]);
  assert.ok(native.assignments[0].includes(`<operator-episode-task>\n${f.taskId}\n</operator-episode-task>`));
  assert.equal(native.launches.length, 2);
  assert.equal(native.launches[1].worktreeId, current.worktreeId);
  assert.deepEqual(native.startup, ["launch", "get-state", "execute"]);
  assert.equal(f.git(current.worktree, "rev-parse", "HEAD"), baseRef);
  assert.equal(f.git(current.worktree, "branch", "--show-current"), current.branch);
  assert.equal(f.view().status, "In Progress");
  const observeBinding = () => createTaskEpisode(f.taskId, "observe-binding", f.ctx,
    retire ? { ...dependencies, ownership: undefined } : dependencies,
    { operationId: current.operationId, sessionId: current.episodeId });
  if (!retire) {
    assert.deepEqual(current.terminalHandles, ["recovered-terminal", "timed-out-terminal"],
      "retain the earlier launch receipt without adopting the unrelated shell");
    const primaryIndex = native.terminals.findIndex((terminal) => terminal.handle === current.terminalHandle);
    const primary = native.terminals[primaryIndex];
    native.terminals[primaryIndex] = { ...primary, handle: "replacement-primary" };
    orca.readTerminalScreen = async () => ({ source: "screen", text: "← manage" });
    await assert.rejects(observeBinding(), /originally owned primary Orca terminal/);
    assert.deepEqual(f.diskRecord(), current);
    native.terminals[primaryIndex] = primary;
    // Change only the label of a real, fully bound fixture record. This is not
    // a suggested recovery step; it proves dispatch depends on the requested action.
    const inactive = { ...current, status: "inactive" };
    f.ownership.write(f.root, inactive);
    assert.deepEqual(f.diskRecord(), inactive);
    assert.equal((await observeBinding()).status, "active");
  }
  const replay = await observeBinding();
  assert.equal(replay.reused, true);
  assert.equal(replay.terminalHandle, current.terminalHandle);
  assert.deepEqual(replay.terminalHandles, current.terminalHandles);
  if (!retire) {
    f.git(current.worktree, "push", "-qu", "origin", current.branch);
    const cleanup = new CliTaskEpisodeCleanupAdapter(f.root, baseRef, {
      sessions: publisher,
      runner: { run(command, args, options) {
        if (command !== "orca") return f.runner.run(command, args, options);
        assert.ok(args.includes(`id:${worktree.id}`));
        const result = args[0] === "terminal" && args[1] === "list" ? { terminals: native.terminals }
          : args[0] === "worktree" && args[1] === "show" ? { worktree: { ...worktree,
            identity: { key: worktree.identity }, projectHostSetupId: placement.id } } : assert.fail("unexpected Orca mutation");
        return { status: 0, stdout: JSON.stringify({ ok: true, result }), stderr: "" };
      } },
    });
    const beforeCleanup = f.diskRecord();
    await assert.rejects(finalizeTaskEpisodeCleanup(f.taskId, baseRef, "abandoned", f.ctx, { cleanup,
      taskRunner: f.runner }), /foreign Orca terminal/);
    assert.deepEqual(f.diskRecord(), beforeCleanup);
    assert.deepEqual(native.terminals.find((terminal) => terminal.handle === existingShell.handle), existingShell);
  }
  assert.deepEqual(replay.sessionObservation.messages, [{ role: "user", content: native.assignments[0] }]);
  await assert.rejects(createTaskEpisode(f.taskId, "launch-with-bound-session", f.ctx,
    retire ? { ...dependencies, ownership: undefined } : dependencies,
    { operationId: current.operationId }), /collides with session or terminal resources/);
  assert.equal(native.assignments.length, 1);
  assert.equal(native.launches.length, 2);
  const registry = JSON.parse(readFileSync(join(f.root, ".prime-claw", "ownership.json"), "utf8"));
  assert.deepEqual(registry.owners[foreign.ownerSessionId], foreign);
  assert.equal(f.git(foreignPath, "rev-parse", "HEAD"), baseRef);
  assert.equal(f.git(foreignPath, "branch", "--show-current"), foreign.branch);
}

test("independent status publication incorporates an authorized selected-ticket edit without whole-store dirt or frozen-head approval", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  const before = f.codeSnapshot();
  appendFileSync(join(f.root, f.task.path), "\nAuthorized selected-ticket evidence.\n");
  const result = await commitConversationTaskStatus(f.statusOptions);
  assert.equal(result.taskHistory.status, "published");
  assert.match(readFileSync(join(f.root, f.task.path), "utf8"), /Authorized selected-ticket evidence/);
  assert.equal(f.view().status, "In Progress");
  assert.equal(f.git(f.store, "rev-parse", "HEAD"), f.remoteHead(TASK_HISTORY_REF));
  assert.deepEqual(f.taskCommitPaths(), [f.task.path.replace(/^\.backlog\//, "")]);
  assert.deepEqual(f.codeSnapshot(), before);
});

test("independent status publication preserves exact identity checks before native edit", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  const published = f.remoteHead(TASK_HISTORY_REF);
  for (const [patch, pattern] of [
    [{ taskId: "FOREIGN-1" }, /native-read-failed/],
    [{ taskPath: ".backlog/tasks/foreign.md" }, /changed project or path/],
  ]) await assert.rejects(() => commitConversationTaskStatus({ ...f.statusOptions, ...patch,
    resolveTask: () => assert.fail("do not capture a full native read"),
  }), pattern);
  assert.equal(f.git(f.store, "rev-parse", "HEAD"), published);
  assert.equal(f.view().status, "In Planning");
});

test("independent status publication reports task push failure without claiming success or discarding local evidence", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  const before = f.codeSnapshot(), published = f.remoteHead(TASK_HISTORY_REF);
  const run = f.runner.run.bind(f.runner);
  f.runner.run = (command, args, options) => command === "git" && args[0] === "-C" && args[1] === f.store && args[2] === "push"
    ? { status: 1, stdout: "", stderr: "fixture task-history push rejected" } : run(command, args, options);
  await assert.rejects(() => commitConversationTaskStatus(f.statusOptions), /did not return published task-history evidence.*push-uncertain/);
  assert.equal(f.remoteHead(TASK_HISTORY_REF), published);
  assert.notEqual(f.git(f.store, "rev-parse", "HEAD"), published);
  assert.equal(f.view().status, "In Progress", "retain the unpublished local task mutation for recovery");
  assert.deepEqual(f.taskCommitPaths(), [f.task.path.replace(/^\.backlog\//, "")]);
  assert.deepEqual(f.codeSnapshot(), before);
  assert.equal(f.record, null);
});

test("independent status publication reports success without attributing a concurrent code HEAD advance to task work", async (t) => {
  const f = independentStatusFixture(t); if (!f) return;
  const before = f.git(f.root, "rev-parse", "HEAD");
  const result = await commitConversationTaskStatus({ ...f.statusOptions, async publishTaskHistory(input) {
    const publication = await publishTaskHistoryMutation(input);
    assert.equal(publication.status, "published");
    f.git(f.root, "commit", "--allow-empty", "-qm", "concurrent code HEAD mutation");
    return publication;
  } });
  assert.equal(result.taskHistory.status, "published");
  assert.equal(result.commit, before, "the reported code basis is the observation taken before the task operation");
  assert.notEqual(f.git(f.root, "rev-parse", "HEAD"), before);
  assert.equal(f.git(f.store, "rev-parse", "HEAD"), f.remoteHead(TASK_HISTORY_REF));
  assert.equal(f.view().status, "In Progress", "do not hide or undo a task publication that already succeeded");
});

test("reserved task allocates a local worktree from the status commit and assigns execute once", async () => {
  const f = harness({ record: taskReservation() });
  f.ctx.sessionManager.getHeader = () => ({ rlmDepth: 3 });
  f.filesystem.exists = () => false;
  f.git.head = () => TASK_BASE;
  const createWorktree = f.git.createWorktree.bind(f.git);
  f.git.createWorktree = (repo, branch, path, base) => {
    createWorktree(repo, branch, path, base);
    writeFileSync(join(path, ".agents/skills/execute/SKILL.md"), "EDITED OWNER SELECTION POLICY\n");
  };
  const result = await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  assert.equal(result.version, 2);
  assert.equal(result.status, "active");
  assert.equal(result.reused, false);
  assert.equal(result.head, TASK_BASE);
  const localCreate = f.calls.find((call) => call[0] === "local-create");
  assert.equal(localCreate[3], TASK_BASE);
  const names = f.calls.map((call) => call[0]);
  assert.ok(names.indexOf("ownership") < names.indexOf("local-create"));
  assert.equal(names.filter((name) => name === "fresh").length, 1);
  assert.equal(names.filter((name) => name === "execute").length, 1);
  assert.equal(names.includes("promote"), false);
  assert.equal(names.includes("commit"), false);
  const execute = f.calls.find((call) => call[0] === "execute");
  assert.match(execute[1], /<operator-episode-task>\s*PRIMECLAW-10\.38\s*<\/operator-episode-task>/);
  assert.match(execute[1], /<operator-episode-owner-session>\s*owner\s*<\/operator-episode-owner-session>/);
  assert.match(execute[1], /EDITED OWNER SELECTION POLICY/);
  assert.doesNotMatch(execute[1], /exact owning Conversation registry key|never substitute the current session ID/);
});

test("reserved task allocates through exact Orca placement and proves provider before one execute", async () => {
  const f = harness({ record: taskReservation({ engine: "orca", projectSetupId: "setup-local" }) });
  f.ctx.sessionManager.getHeader = () => ({ rlmDepth: 3 });
  bindTaskOrcaHead(f);
  const getState = f.publisher.getState;
  f.publisher.getState = async (route) => {
    f.calls.push(["get-state", route]);
    return getState(route);
  };
  f.orca.listTerminals = async () => [
    { handle: "fallback", connected: true, writable: true, agentIdentity: "shell", worktreeId: f.wt.id, worktreePath: f.wt.path, visible: true },
    { handle: "terminal", connected: true, writable: true, agentIdentity: "prime-agent", worktreeId: f.wt.id, worktreePath: f.wt.path, tabId: "tab", leafId: "leaf", visible: true },
  ];
  const result = await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  assert.equal(result.version, 2);
  assert.equal(result.engine, "orca");
  assert.equal(result.status, "active");
  assert.equal(result.head, TASK_BASE);
  assert.deepEqual(result.terminalHandles, ["fallback", "terminal"], "retain the shell created with the fresh worktree");
  const names = f.calls.map((call) => call[0]);
  assert.ok(names.indexOf("ownership") < names.indexOf("orca-create"));
  assert.deepEqual(f.calls.filter(([name]) => name === "task-terminal"), [
    ["task-terminal", { worktreeId: f.wt.id, model: f.ctx.model, routingEnvironmentId: undefined }],
  ]);
  assert.deepEqual(f.calls.filter(([name]) => name === "get-state"), [["get-state", "route"]]);
  assert.ok(names.indexOf("task-terminal") < names.indexOf("get-state"));
  assert.ok(names.indexOf("get-state") < names.indexOf("execute"));
  assert.equal(names.some((name) => ["promote", "commit", "fresh", "auto-create", "auto-run", "auto-remove", "handoff"].includes(name)), false);
  const assignments = f.calls.filter(([name]) => name === "execute");
  assert.equal(assignments.length, 1);
  assert.match(assignments[0][1], /<operator-episode-task>\s*PRIMECLAW-10\.38\s*<\/operator-episode-task>/);
  assert.match(assignments[0][1], /<operator-episode-owner-session>\s*owner\s*<\/operator-episode-owner-session>/);
});

for (const [observed, detail] of [[{ provider: "different-provider" }, "different-provider"], [undefined, "unavailable"]]) {
  test(`task Orca allocation stops without execute when native provider is ${detail}`, async (t) => {
    const f = harness({ record: taskReservation({ engine: "orca", projectSetupId: "setup-local" }) });
    t.after(() => rmSync(f.root, { recursive: true, force: true }));
    bindTaskOrcaHead(f);
    const getState = f.publisher.getState;
    f.publisher.getState = async (route) => ({ ...await getState(route), model: observed });
    await assert.rejects(allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps), {
      message: new RegExp(`requested provider, observed ${detail}; initial execute was not sent`),
    });
    const failed = structuredClone(f.record);
    assert.equal(failed.status, "uncertain");
    assert.equal(failed.terminalHandle, "terminal");
    assert.equal(failed.episodeId, "episode");
    await assert.rejects(allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps), /ownership is uncertain/);
    assert.deepEqual(f.record, failed);
    assert.equal(f.calls.filter(([name]) => name === "task-terminal").length, 1);
    assert.equal(f.calls.some(([name]) => ["execute", "fresh", "auto-create", "auto-run"].includes(name)), false);
  });
}


test("missing reserved Orca setup becomes uncertain without resource creation", async () => {
  const f = harness({ record: taskReservation({ engine: "orca", projectSetupId: "setup-local" }), setups: [] });
  await assert.rejects(
    allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps),
    /no longer ready/,
  );
  assert.equal(f.record.status, "uncertain");
  assert.equal(f.calls.some((call) => ["orca-create", "task-terminal", "auto-create", "auto-run", "fresh", "execute"].includes(call[0])), false);
});

test("active task-native allocation replay retains a non-main target and exact base after that target advances", async () => {
  const f = harness({ record: taskReservation({ engine: "orca", projectSetupId: "setup-local", integrationBranch: TASK_INTEGRATION_BRANCH }) });
  bindTaskIntegrationBranch(f);
  bindTaskOrcaHead(f);
  await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  const initial = structuredClone(f.record);
  assert.equal(initial.baseRef, TASK_BASE);
  assert.equal(initial.integrationBranch, TASK_INTEGRATION_BRANCH);
  assert.equal(f.calls.find(([kind]) => kind === "orca-create")[1].baseRef, TASK_BASE);
  f.git.head = (path) => path === f.root ? "d".repeat(40) : TASK_BASE;
  f.calls.length = 0;
  const result = await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  assert.equal(result.status, "active");
  assert.equal(result.reused, true);
  assert.deepEqual(f.record, initial);
  assert.equal(f.git.branch(f.root), TASK_INTEGRATION_BRANCH);
  assert.equal(f.calls.some((call) => ["orca-create", "local-create", "task-terminal", "auto-create", "auto-run", "fresh", "execute"].includes(call[0])), false);
  assert.equal(f.calls.some((call) => call[0] === "orca-show"), true);
  bindTaskIntegrationBranch(f, "main");
  f.calls.length = 0;
  await assert.rejects(allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps), /integration branch|integration target/);
  assert.deepEqual(f.record, initial);
  assert.equal(f.calls.some(([kind]) => ["ownership", "orca-create", "local-create", "task-terminal", "auto-create", "auto-run", "fresh", "execute", "reopen"].includes(kind)), false);
});


test("active task-native replay reopens the exact durable session without requesting a name", async () => {
  const f = harness({ record: taskReservation({ engine: "orca", projectSetupId: "setup-local" }) });
  bindTaskOrcaHead(f);
  await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  f.calls.length = 0;
  f.publisher.list = async () => [{
    sessionId: "episode",
    sessionFile: join(f.root, "episode.jsonl"),
    cwd: f.worktree,
    isSessionActive: false,
    isStreaming: false,
    isCompacting: false,
    queuedCount: 0,
  }];
  const result = await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  assert.equal(result.reused, true);
  const reopen = f.calls.find((call) => call[0] === "reopen");
  assert.deepEqual({ ...reopen[1], model: undefined }, { sessionId: "episode", sessionFile: join(f.root, "episode.jsonl"), worktree: f.worktree, model: undefined });
  assert.equal(f.calls.some((call) => ["orca-create", "task-terminal", "auto-create", "auto-run", "execute"].includes(call[0])), false);
});


test("resident reopen omits name but still requires exact returned identity and a usable route", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-resident-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const saved = { sessionId: "saved-id", sessionFile: join(root, "saved.jsonl"), worktree: root };
  writeFileSync(saved.sessionFile, "fixture");
  const expected = { activeSessionId: "route", sessionId: saved.sessionId, sessionFile: saved.sessionFile };
  const native = { ...expected, cwd: root, sessionName: "user-chosen name" };
  let response = native;
  const publisher = new PrimeSessionPublisher({
    async request(command) {
      assert.equal(command.type, "create");
      assert.equal(command.sessionPath, saved.sessionFile);
      assert.equal(command.config.cwd, saved.worktree);
      assert.equal(command.lifecycle, "resident");
      assert.equal(Object.hasOwn(command, "name"), false);
      return { success: true, data: response };
    },
  });
  assert.deepEqual(await publisher.reopen(saved), expected);
  for (const mismatch of [
    { sessionId: "foreign" }, { sessionFile: join(root, "foreign.jsonl") }, { cwd: dirname(root) },
  ]) {
    response = { ...native, ...mismatch };
    await assert.rejects(publisher.reopen(saved), (error) =>
      error instanceof EpisodeStateUncertainError && /mismatched identity/.test(error.cause?.message));
  }
  response = { ...native, activeSessionId: undefined };
  await assert.rejects(publisher.reopen(saved), (error) =>
    error instanceof EpisodeStateUncertainError && /without a usable active-session identity/.test(error.cause?.message));
});

test("fresh resident publication still requests and verifies its name", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-fresh-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sessionFile = join(root, "fresh.jsonl");
  const requested = "fresh-episode";
  let returned = requested;
  const publisher = new PrimeSessionPublisher({
    async request(command) {
      assert.equal(command.name, requested);
      return { success: true, data: { activeSessionId: "route", sessionId: "fresh-id", sessionFile, cwd: root, sessionName: returned } };
    },
  }, { create: () => ({ getSessionId: () => "fresh-id", getSessionFile: () => sessionFile, flushNow: () => writeFileSync(sessionFile, "fixture") }) });
  const fresh = { worktree: root, sessionName: requested };
  assert.equal((await publisher.createFresh(fresh)).activeSessionId, "route");
  returned = "unexpected name";
  await assert.rejects(publisher.createFresh(fresh), (error) => error instanceof EpisodeStateUncertainError && /mismatched identity/.test(error.cause?.message));
});

test("active task-native replay rejects the durable session in a foreign checkout", async () => {
  const f = harness({ record: taskReservation({ engine: "orca", projectSetupId: "setup-local" }) });
  bindTaskOrcaHead(f);
  await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  f.calls.length = 0;
  f.publisher.list = async () => [{
    activeSessionId: "foreign-route",
    sessionId: "episode",
    sessionFile: join(f.root, "episode.jsonl"),
    cwd: f.root,
    isSessionActive: false,
    isStreaming: false,
    isCompacting: false,
    queuedCount: 0,
  }];
  await assert.rejects(
    allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps),
    /not rooted at the owned worktree/,
  );
  assert.equal(f.calls.some((call) => ["reopen", "orca-create", "task-terminal", "auto-create", "auto-run", "fresh", "execute"].includes(call[0])), false);
});

test("task-native allocation rejects mismatched ownership before resource mutation", async () => {
  const f = harness({ record: taskReservation() });
  await assert.rejects(
    allocateReservedTaskEpisode("PRIMECLAW-99", f.ctx, f.deps),
    /conflicts on taskId/,
  );
  assert.equal(f.record.status, "provisioning");
  assert.equal(f.calls.some((call) => ["ownership", "orca-create", "local-create", "fresh", "execute"].includes(call[0])), false);
  f.ctx.sessionManager.getSessionId = () => "foreign-owner";
  await assert.rejects(
    allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps),
    /No durable task-native Episode reservation/,
  );
  assert.equal(f.record.status, "provisioning");
  assert.equal(f.calls.some((call) => ["ownership", "orca-create", "local-create", "fresh", "execute"].includes(call[0])), false);
});

test("task-native fresh allocation refuses a different integration target before resource mutation", async () => {
  const f = harness({ record: taskReservation({ integrationBranch: TASK_INTEGRATION_BRANCH }) });
  const original = structuredClone(f.record);
  await assert.rejects(allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps), /integration branch|integration target/);
  assert.deepEqual(f.record, original);
  assert.equal(f.calls.some(([kind]) => ["ownership", "orca-create", "local-create", "task-terminal", "auto-create", "auto-run", "fresh", "execute"].includes(kind)), false);
});

test("same-target code advancement preserves the reserved allocation base without frozen-head approval", async () => {
  const f = harness({ record: taskReservation({ integrationBranch: TASK_INTEGRATION_BRANCH }) });
  bindTaskIntegrationBranch(f);
  f.filesystem.exists = () => false;
  f.git.head = (cwd) => cwd === f.root ? "d".repeat(40) : TASK_BASE;
  const result = await allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps);
  assert.equal(result.baseRef, TASK_BASE);
  assert.equal(result.head, TASK_BASE);
  assert.equal(result.integrationBranch, TASK_INTEGRATION_BRANCH);
  assert.equal(f.calls.filter(([kind]) => kind === "local-create").length, 1);
  assert.equal(f.calls.filter(([kind]) => kind === "execute").length, 1);
});

test("partial provisioning becomes uncertain and cannot replay allocation", async () => {
  const f = harness({ record: taskReservation({ worktreeName: "already-derived" }) });
  await assert.rejects(
    allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps),
    /already contains resource identity/,
  );
  assert.equal(f.record.status, "uncertain");
  assert.equal(f.calls.some((call) => ["orca-create", "local-create", "fresh", "execute"].includes(call[0])), false);
  f.calls.length = 0;
  await assert.rejects(
    allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps),
    /ownership is uncertain/,
  );
  assert.equal(f.calls.some((call) => ["orca-create", "local-create", "fresh", "execute"].includes(call[0])), false);
});

test("task-native local mutation failure preserves bound identity as uncertain", async () => {
  const f = harness({ record: taskReservation() });
  f.filesystem.exists = () => false;
  f.git.createWorktree = () => { throw new Error("ambiguous task worktree create"); };
  await assert.rejects(
    allocateReservedTaskEpisode("PRIMECLAW-10.38", f.ctx, f.deps),
    /ambiguous task worktree create/,
  );
  assert.equal(f.record.status, "uncertain");
  assert.match(f.record.worktreeName, /primeclaw-10-38-episode-task-ope/);
  assert.match(f.record.branch, /^episode\/primeclaw-10-38-task-ope/);
  assert.equal(f.record.head, TASK_BASE);
  assert.equal(f.calls.some((call) => ["fresh", "execute"].includes(call[0])), false);
});



function allocatedPreSessionFixture({ missingPrior = false, oversized = false } = {}) {
  const f = harness();
  f.wt.projectSetupId = "afb6537c-e643-4a5f-b284-f0f627ddcbdf";
  const storeDir = join(f.worktree, "backlog");
  const storePath = "tasks/primeclaw-45.md";
  const taskPath = `backlog/${storePath}`;
  const remote = join(f.root, "task-remote.git");
  execFileSync("git", ["init", "--bare", "-q", remote]);
  execFileSync("git", ["init", "-q", "-b", "prime-claw/tasks", storeDir]);
  const git = (...args) => execFileSync("git", ["-C", storeDir, ...args], { encoding: "utf8" }).trim();
  git("config", "user.name", "Test"); git("config", "user.email", "test@example.invalid");
  git("remote", "add", "origin", remote);
  mkdirSync(join(storeDir, "tasks"));
  writeFileSync(join(storeDir, "config.yml"), "project_name: Fixture\ntask_prefix: PRIMECLAW\n");
  const ticket = join(storeDir, storePath);
  const body = "---\nid: PRIMECLAW-45\ntitle: Existing task\nstatus: In Progress\n---\n\n## Description\n\n<!-- SECTION:DESCRIPTION:BEGIN -->\n"
    + (oversized ? "Large valid task content. \n".repeat(45_000) : "Existing task content.\n")
    + "<!-- SECTION:DESCRIPTION:END -->\n";
  writeFileSync(ticket, body);
  git("add", "."); git("commit", "-qm", "reserved checkpoint");
  const recorded = missingPrior ? "b".repeat(40) : git("rev-parse", "HEAD");
  appendFileSync(ticket, "\nPublished fixture marker.\n");
  git("commit", "-qam", "published checkpoint");
  git("push", "-q", "origin", "HEAD:refs/heads/prime-claw/tasks");
  const publishedHead = git("rev-parse", "HEAD");
  appendFileSync(ticket, "\nRetained local fixture marker.\n");
  git("commit", "-qam", "local checkpoint");
  const head = git("rev-parse", "HEAD");
  if (oversized) {
    execFileSync("git", ["clone", "-q", "--branch", "prime-claw/tasks", remote, join(f.root, "backlog")]);
  }
  const original = taskReservation({
    provider: "backlog", taskId: "PRIMECLAW-45", status: "uncertain", engine: "orca",
    operationId: "f63a69a7-3e66-4b20-b258-2a599c4160e1", projectSetupId: f.wt.projectSetupId,
    worktreeName: "prime-claw-primeclaw-45-episode-f63a69a7", worktreeId: f.wt.id,
    worktreeIdentity: f.wt.identity, worktree: f.worktree, branch: f.wt.branch, head: TASK_BASE,
    taskPath, providerRevision: recorded, taskEvidence: { schemaVersion: 1, task: {
      id: "PRIMECLAW-45", path: taskPath, status: "In Progress", nativeExtra: { retained: "legacy snapshot marker" },
    } }, uncertaintyReason: "Independent Backlog preparation failed before session start",
  });
  f.ownership.write(f.root, original);
  f.ownership.write(f.root, taskReservation({ ownerSessionId: "foreign-owner", taskId: "PRIMECLAW-99" }));
  if (!oversized) {
    f.deps.taskResolver = () => taskSelection(f, { taskId: original.taskId, nativeView: original.taskEvidence });
    f.deps.admissionRunner = { run(command, args, options) {
      if (command === "git") return new ProcessCommandRunner().run(command, args, options);
      assert.fail(`unexpected native command before initial assignment: ${command}`);
    } };
  }
  f.deps.prepareEpisodeTaskHistory = ({ targetWorktree }) => {
    assert.equal(targetWorktree, f.worktree); f.calls.push(["prepare-existing"]);
    return { status: "prepared", storeDir, remote: "origin", head, publishedHead };
  };
  f.orca.showWorktree = async () => ({ ...f.wt, head: TASK_BASE });
  const terminal = { handle: "terminal", connected: true, writable: true, agentIdentity: "prime-agent",
    worktreeId: f.wt.id, worktreePath: f.worktree, tabId: "tab", leafId: "leaf", visible: true };
  f.launched = false;
  f.orca.launchTaskTerminal = async (args) => { f.calls.push(["task-terminal", args]); f.launched = true; return terminal.handle; };
  f.orca.listTerminals = async () => f.launched ? [terminal]
    : [{ ...terminal, handle: "shell", agentIdentity: undefined }];
  const session = { sessionId: "original-episode", activeSessionId: "original-route", sessionFile: join(f.root, "original.jsonl"), cwd: f.worktree };
  f.publisher.list = async () => f.launched ? [session] : [];
  f.publisher.getState = async (route) => {
    f.calls.push(["get-state", route]);
    return { ...session, model: { provider: "provider" }, sessionActions: { queuedCount: 0, followUps: [] } };
  };
  f.publisher.getMessages = async () => [{ role: "user", content: [{ type: "text", text: "ORIGINAL EXECUTE ASSIGNMENT" }], source: "extension" }];
  const tools = new Map();
  createReviewedPlanExtension({ ...f.deps, placementResolver: async () => assert.fail("no placement reselection"),
    commitTaskStatus: () => assert.fail("no status publication"), reserveTaskOwnership: () => assert.fail("no reservation"),
  })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {},
    sendUserMessage() { assert.fail("no second assignment"); } });
  f.calls.length = 0;
  return { ...f, original, session, terminal, tools, gitTask: git, publishedHead, localHead: head, storePath, remote, get current() { return f.ownership.read(f.root, "owner"); } };
}

test("registered existing-operation continuation proves oversized legacy Backlog evidence and launches once", async (t) => {
  const f = allocatedPreSessionFixture({ oversized: true });
  t.after(() => rmSync(f.root, { recursive: true, force: true }));
  const primaryStore = join(f.root, "backlog");
  assert.equal(execFileSync("git", ["-C", primaryStore, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(), f.publishedHead);
  assert.equal(execFileSync("git", ["-C", primaryStore, "status", "--porcelain"], { encoding: "utf8" }), "");
  const native = spawn("backlog", ["task", "view", "--json", "--", f.original.taskId],
    { cwd: f.root, stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(native, "close");
  let nativeBytes = 0;
  native.stdout.on("data", (chunk) => { nativeBytes += chunk.length; });
  assert.deepEqual(await closed, [0, null]);
  assert.ok(nativeBytes > 1024 * 1024, "committed primary task must exceed the default sync buffer");
  const foreign = structuredClone(f.ownership.read(f.root, "foreign-owner"));
  writeFileSync(join(f.worktree, "foreign.txt"), "preserved working bytes");
  const tool = f.tools.get("create_task_episode");
  const selection = { taskId: f.original.taskId, operationId: f.original.operationId, host: `id:${f.original.projectSetupId}` };
  const move = (from, to) => execFileSync("git", ["-C", primaryStore, "mv", "--", from, to]);
  const movedPath = "tasks/primeclaw-45 - moved.md";
  move(f.storePath, movedPath);
  const wrongPath = await tool.execute("moved-primary-ticket", selection, undefined, undefined, f.ctx);
  assert.equal(wrongPath.details.error, "Existing-operation request does not match exact task ownership and placement");
  assert.deepEqual(f.current, f.original);
  assert.deepEqual(f.calls, []);
  move(movedPath, f.storePath);
  const result = await tool.execute("continue-original", selection, undefined, undefined, f.ctx);
  assert.equal(result.isError, undefined, result.details.error?.slice(0, 500));
  assert.equal(result.details.status, "active");
  for (const key of ["ownerSessionId", "provider", "taskId", "taskPath", "operationId", "baseRef", "engine", "projectSetupId", "worktreeName", "worktreeId", "worktreeIdentity", "worktree", "branch", "head"])
    assert.equal(result.details[key], f.original[key], key);
  assert.equal(result.details.episodeId, f.session.sessionId);
  assert.match(result.content[0].text, /One fixed execute assignment was admitted/);
  assert.deepEqual(f.calls.filter(([name]) => ["task-terminal", "get-state", "execute"].includes(name)).map(([name]) => name),
    ["task-terminal", "get-state", "execute"]);
  assert.deepEqual(f.calls.find(([name]) => name === "task-terminal")[1].model, f.ctx.model);
  assert.equal(f.calls.filter(([name]) => name === "prepare-existing").length, 1);
  assert.equal(f.calls.some(([name]) => ["orca-create", "local-create", "fresh", "auto-create", "auto-run", "promote", "commit", "setups"].includes(name)), false);
  assert.equal(readFileSync(join(f.worktree, "foreign.txt"), "utf8"), "preserved working bytes");
  assert.deepEqual(f.ownership.read(f.root, "foreign-owner"), foreign);
  const prompt = f.calls.find(([name]) => name === "execute")[1];
  assert.ok(prompt.includes("PRIMECLAW-45"));
  const evidence = JSON.parse(prompt.match(/<provider-task-observation>\n([^\n]+)\n<\/provider-task-observation>/)[1]);
  const repository = evidence.currentTaskEvidence.repository;
  const ref = (commit) => ({ kind: "backlog-git", repository, commit, path: f.storePath });
  assert.deepEqual(repository, { topology: "independent", identity: createHash("sha256").update(`remote:${f.remote}`).digest("hex") });
  assert.deepEqual(evidence, { previousProviderRevision: f.original.providerRevision, publishedProviderRevision: f.publishedHead,
    previousTaskEvidence: ref(f.original.providerRevision), currentTaskEvidence: ref(f.publishedHead), localTaskEvidence: ref(f.localHead) });
  assert.equal(f.current.providerRevision, f.publishedHead);
  assert.deepEqual(f.current.taskEvidence, evidence.currentTaskEvidence);
  assert.equal(f.gitTask("rev-parse", "HEAD"), f.localHead);
  assert.doesNotMatch(prompt, /legacy snapshot marker|Large valid task content/);
  f.calls.length = 0;
  const replay = await f.tools.get("create_task_episode").execute("same-binding", {
    taskId: f.original.taskId, operationId: f.original.operationId, sessionId: f.session.sessionId,
  }, undefined, undefined, f.ctx);
  assert.equal(replay.details.reused, true);
  assert.equal(f.calls.some(([name]) => ["task-terminal", "auto-create", "auto-run", "execute", "fresh", "orca-create", "local-create"].includes(name)), false);
});

test("legacy Backlog pre-session recovery refuses missing committed history without launch or replacement", async (t) => {
  const f = allocatedPreSessionFixture({ missingPrior: true });
  t.after(() => rmSync(f.root, { recursive: true, force: true }));
  const stopped = await f.tools.get("create_task_episode").execute("missing-prior", {
    taskId: f.original.taskId, operationId: f.original.operationId,
  }, undefined, undefined, f.ctx);
  assert.equal(stopped.isError, true);
  assert.ok(stopped.details.error.includes(`previous evidence at ${f.original.providerRevision} is unavailable before session start`));
  assert.doesNotMatch(JSON.stringify(stopped), /legacy snapshot marker/);
  for (const key of ["taskEvidence", "providerRevision", "operationId", "worktreeId", "worktree", "branch"])
    assert.deepEqual(f.current[key], f.original[key], key);
  assert.equal(f.gitTask("rev-parse", "HEAD"), f.localHead);
  assert.equal(f.calls.some(([name]) => ["task-terminal", "auto-create", "auto-run", "execute", "fresh", "orca-create", "local-create"].includes(name)), false);
});

test("missing recorded session never permits launch over an actual session; explicit same-operation binding sends nothing", async () => {
  const f = allocatedPreSessionFixture();
  f.publisher.list = async () => [f.session];
  f.orca.listTerminals = async () => [f.terminal];
  const before = structuredClone(f.current);
  const refused = await f.tools.get("create_task_episode").execute("no-absence-inference", {
    taskId: f.original.taskId, operationId: f.original.operationId,
  }, undefined, undefined, f.ctx);
  assert.equal(refused.isError, true);
  assert.match(refused.details.error, /collides.*original-episode/);
  assert.deepEqual(f.current, before);
  const bound = await f.tools.get("create_task_episode").execute("bind-delivered", {
    taskId: f.original.taskId, operationId: f.original.operationId, sessionId: f.session.sessionId,
  }, undefined, undefined, f.ctx);
  assert.equal(bound.isError, undefined, JSON.stringify(bound));
  assert.equal(bound.details.reused, true);
  assert.equal(bound.details.episodeId, f.session.sessionId);
  assert.equal(bound.details.sessionObservation.messages[0].content[0].text, "ORIGINAL EXECUTE ASSIGNMENT");
  assert.match(bound.content[0].text, /No new execute assignment was sent.*ORIGINAL EXECUTE ASSIGNMENT/);
  assert.equal(f.calls.some(([name]) => ["task-terminal", "auto-create", "auto-run", "execute", "fresh", "orca-create", "local-create", "prepare-existing"].includes(name)), false);
});

test("existing-operation targeting and native launch uncertainty preserve original resources without replay", async () => {
  const f = allocatedPreSessionFixture();
  const before = structuredClone(f.current);
  for (const params of [
    { taskId: f.original.taskId, operationId: "foreign-operation" },
    { taskId: f.original.taskId, operationId: f.original.operationId, host: "id:foreign" },
    { taskId: f.original.taskId, operationId: f.original.operationId, sessionId: "foreign-session" },
  ]) {
    const result = await f.tools.get("create_task_episode").execute("foreign", params, undefined, undefined, f.ctx);
    assert.equal(result.isError, true); assert.deepEqual(f.current, before);
  }
  f.orca.launchTaskTerminal = async () => { f.calls.push(["task-terminal"]); throw new OrcaMutationUncertainError("candidate launch", "lost reply"); };
  const failed = await f.tools.get("create_task_episode").execute("uncertain-launch", {
    taskId: f.original.taskId, operationId: f.original.operationId,
  }, undefined, undefined, f.ctx);
  assert.equal(failed.isError, true);
  assert.equal(f.current.operationId, f.original.operationId);
  assert.equal(f.current.status, "uncertain");
  assert.equal(f.current.terminalHandle, undefined);
  assert.equal(f.current.worktreeId, f.original.worktreeId);
  const noRetry = await f.tools.get("create_task_episode").execute("without-exact-continuation", {
    taskId: f.original.taskId,
  }, undefined, undefined, f.ctx);
  assert.equal(noRetry.isError, true);
  assert.equal(f.calls.filter(([name]) => name === "task-terminal").length, 1);
  assert.equal(f.calls.some(([name]) => ["execute", "fresh", "auto-create", "auto-run"].includes(name)), false);
});

test("production publisher returns native messages for exact session route without sending", async () => {
  const calls = []; const messages = [{ role: "user", content: "original assignment", nativeExtra: null }];
  const publisher = new PrimeSessionPublisher({ async request(request) { calls.push(request); return { success: true, data: { messages } }; }, close() {} });
  assert.deepEqual(await publisher.getMessages("exact-route"), messages);
  assert.deepEqual(calls, [{ type: "get_messages", activeSessionId: "exact-route" }]);
});

// Every cleanup Git fixture uses its own bare transport, never host remotes.
function configureCleanupUpstream(root, branch, ref = `refs/heads/${branch}`, remote = "delivery") {
  const remotePath = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-remote-"));
  execFileSync("git", ["init", "--bare", "-q", remotePath]);
  execFileSync("git", ["-C", root, "remote", "add", remote, remotePath]);
  execFileSync("git", ["-C", root, "push", "-q", remote, `${branch}:${ref}`]);
  execFileSync("git", ["-C", root, "config", `branch.${branch}.remote`, remote]);
  execFileSync("git", ["-C", root, "config", `branch.${branch}.merge`, ref]);
  return { remote, ref, remotePath };
}

function cleanupTransportFixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-cleanup-transport-")));
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main"); git("config", "user.name", "Fixture"); git("config", "user.email", "fixture@example.test");
  writeFileSync(join(root, "README.md"), "base\n"); git("add", "."); git("commit", "-qm", "base");
  const head = git("rev-parse", "HEAD"), branch = "episode-local";
  git("branch", branch, head);
  const upstream = configureCleanupUpstream(root, branch, "refs/heads/published-different-name", "renamed-delivery");
  writeFileSync(join(root, "README.md"), "other\n"); git("commit", "-qam", "other");
  const otherHead = git("rev-parse", "HEAD");
  git("push", "-q", upstream.remote, "HEAD:refs/heads/unrelated-main");
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "local",
    ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: head,
    createdAt: "x", updatedAt: "x", worktree: join(root, "absent-worktree"), branch, head,
    episodeId: "episode", episodeSessionFile: join(root, "absent.jsonl"), episodeActiveSessionId: "route" });
  const calls = [];
  const f = { root, git, head, otherHead, branch, record, upstream, calls, beforeCommand: undefined, afterCommand: undefined };
  const runner = { run(command, args, options = {}) {
    assert.equal(command, "git"); calls.push([...args]);
    const intercepted = f.beforeCommand?.(args);
    if (intercepted) return intercepted;
    let result;
    try { result = { status: 0, stdout: execFileSync("git", args, { cwd: options.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
    catch (error) { result = { status: error.status ?? 1, stdout: String(error.stdout ?? ""), stderr: String(error.stderr ?? error) }; }
    f.afterCommand?.(args, result);
    return result;
  } };
  f.adapter = () => new CliTaskEpisodeCleanupAdapter(root, head, { sessions: { async list() { return []; } }, runner });
  f.remoteHead = (remote = upstream.remote, ref = upstream.ref) => git("ls-remote", "--refs", "--", remote, ref).split(/\s+/)[0] || undefined;
  f.localPresent = () => git("for-each-ref", "--format=%(refname)", `refs/heads/${branch}`) !== "";
  t.after(() => { rmSync(root, { recursive: true, force: true }); rmSync(upstream.remotePath, { recursive: true, force: true }); });
  return f;
}

test("cleanup transport deletes the configured renamed remote ref before the local branch", async (t) => {
  const f = cleanupTransportFixture(t), adapter = f.adapter();
  assert.deepEqual((await adapter.inspect(f.record)).upstream, { remote: f.upstream.remote, ref: f.upstream.ref, head: f.head });
  f.beforeCommand = (args) => {
    if (args[0] === "update-ref" && args.includes("-d")) assert.equal(f.remoteHead(), undefined, "remote must be absent before local deletion");
  };
  await adapter.removeBranch(f.record);
  assert.equal(f.remoteHead(), undefined); assert.equal(f.localPresent(), false);
  assert.deepEqual(await adapter.inspect(f.record), {}, "both resources must be proven absent after local deletion");
  assert.deepEqual(f.calls.find((args) => args[0] === "push"), [
    "push", "--porcelain", `--force-with-lease=${f.upstream.ref}:${f.head}`, "--", f.upstream.remotePath, `:${f.upstream.ref}`,
  ]);
});

test("cleanup deletes only the Episode refs while preserving its non-main integration branch and renamed upstream", async (t) => {
  const f = cleanupTransportFixture(t);
  f.git("branch", TASK_INTEGRATION_BRANCH, f.otherHead);
  f.git("push", "-q", f.upstream.remote, `${TASK_INTEGRATION_BRANCH}:refs/heads/published-stack-target`);
  f.git("config", `branch.${TASK_INTEGRATION_BRANCH}.remote`, f.upstream.remote);
  f.git("config", `branch.${TASK_INTEGRATION_BRANCH}.merge`, "refs/heads/published-stack-target");
  f.git("checkout", "-q", TASK_INTEGRATION_BRANCH);
  const record = parseEpisodeOwnership({ ...f.record, integrationBranch: TASK_INTEGRATION_BRANCH });
  const targetBefore = f.git("rev-parse", TASK_INTEGRATION_BRANCH);
  const targetRemoteBefore = f.remoteHead(f.upstream.remote, "refs/heads/published-stack-target");
  assert.equal(exactDirectRemoteBranchHead(f.root, TASK_INTEGRATION_BRANCH), targetRemoteBefore);
  const adapter = f.adapter();
  await adapter.removeBranch(record);
  assert.equal(f.localPresent(), false);
  assert.equal(f.remoteHead(), undefined);
  assert.equal(f.git("branch", "--show-current"), TASK_INTEGRATION_BRANCH);
  assert.equal(f.git("rev-parse", TASK_INTEGRATION_BRANCH), targetBefore);
  assert.equal(f.remoteHead(f.upstream.remote, "refs/heads/published-stack-target"), targetRemoteBefore);
  assert.deepEqual(await adapter.inspect(record), {});
});

test("cleanup refuses an Episode upstream that aliases the integration target without deleting either branch", async (t) => {
  const f = cleanupTransportFixture(t);
  const targetRef = "refs/heads/published-stack-target";
  f.git("branch", TASK_INTEGRATION_BRANCH, f.head);
  f.git("push", "-q", f.upstream.remote, `${TASK_INTEGRATION_BRANCH}:${targetRef}`);
  f.git("config", `branch.${TASK_INTEGRATION_BRANCH}.remote`, f.upstream.remote);
  f.git("config", `branch.${TASK_INTEGRATION_BRANCH}.merge`, targetRef);
  f.git("config", `branch.${f.branch}.merge`, targetRef);
  f.git("checkout", "-q", TASK_INTEGRATION_BRANCH);
  const record = parseEpisodeOwnership({ ...f.record, integrationBranch: TASK_INTEGRATION_BRANCH });
  const branchesBefore = f.git("show-ref", "--heads");
  const targetRemoteBefore = f.remoteHead(f.upstream.remote, targetRef);
  const episodeRemoteBefore = f.remoteHead();
  const adapter = f.adapter();
  for (const operation of ["inspect", "removeUpstream", "removeBranch"]) {
    await assert.rejects(adapter[operation](record), /cannot remove the recorded integration upstream/);
    assert.equal(f.git("show-ref", "--heads"), branchesBefore);
    assert.equal(f.remoteHead(f.upstream.remote, targetRef), targetRemoteBefore);
    assert.equal(f.remoteHead(), episodeRemoteBefore);
    assert.equal(f.git("branch", "--show-current"), TASK_INTEGRATION_BRANCH);
  }
  assert.equal(f.calls.some((args) => args[0] === "push" || (args[0] === "update-ref" && args.includes("-d"))), false);
});

test("cleanup transport resumes either remote or local partial absence using retained exact config", async (t) => {
  for (const absent of ["remote", "local"]) await t.test(absent, async (t) => {
    const f = cleanupTransportFixture(t);
    if (absent === "remote") f.git("push", "-q", f.upstream.remote, `:${f.upstream.ref}`);
    else f.git("update-ref", "-d", `refs/heads/${f.branch}`); // Preserve explicit upstream config.
    const adapter = f.adapter(), snapshot = await adapter.inspect(f.record);
    assert.equal(Boolean(snapshot.branch), absent !== "local");
    assert.equal(Boolean(snapshot.upstream), absent !== "remote");
    await adapter.removeBranch(f.record);
    assert.equal(f.remoteHead(), undefined); assert.equal(f.localPresent(), false);
    assert.deepEqual(await adapter.inspect(f.record), {});
  });
});

test("cleanup transport refuses unresolved upstream after local branch and config are absent", async (t) => {
  const f = cleanupTransportFixture(t);
  f.git("branch", "-D", f.branch); // Unlike update-ref, this also removes branch config.
  await assert.rejects(f.adapter().inspect(f.record), /upstream|config|identity/i);
  assert.equal(f.remoteHead(), f.head);
  assert.equal(f.calls.some((args) => ["push", "branch", "worktree"].includes(args[0])), false);
});

test("only the same cleanup adapter can reuse an upstream it already resolved before external branch config erasure", async (t) => {
  const f = cleanupTransportFixture(t), adapter = f.adapter();
  await adapter.inspect(f.record);
  f.git("push", "-q", f.upstream.remote, `:${f.upstream.ref}`);
  f.git("branch", "-D", f.branch);
  assert.deepEqual(await adapter.inspect(f.record), {});
  await assert.rejects(f.adapter().inspect(f.record), /upstream|config|identity/i);
});

test("cleanup transport blocks actual remote mismatch despite a stale matching tracking ref", async (t) => {
  const f = cleanupTransportFixture(t);
  execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", f.upstream.ref, f.otherHead]);
  await assert.rejects(f.adapter().removeBranch(f.record), /(?:upstream|remote|terminal).*head|head.*(?:upstream|remote)/i);
  assert.equal(f.localPresent(), true); assert.equal(f.remoteHead(), f.otherHead);
  assert.equal(f.calls.some((args) => args[0] === "push" || (args[0] === "update-ref" && args.includes("-d"))), false);
});

test("cleanup transport retains local branch when remote deletion fails or its exact lease races", async (t) => {
  for (const race of [false, true]) await t.test(race ? "remote recreated at another head" : "remote rejects deletion", async (t) => {
    const f = cleanupTransportFixture(t);
    f.beforeCommand = (args) => {
      if (args[0] !== "push") return;
      if (race) {
        execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", "-d", f.upstream.ref]);
        execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", f.upstream.ref, f.otherHead]);
      }
      else return { status: 1, stdout: "", stderr: "synthetic remote deletion rejection" };
    };
    await assert.rejects(f.adapter().removeBranch(f.record), /(?:push|remote|upstream|delet|lease)/i);
    assert.equal(f.localPresent(), true);
    assert.equal(f.remoteHead(), race ? f.otherHead : f.head);
    assert.equal(f.calls.some((args) => args[0] === "update-ref" && args.includes("-d")), false);
  });
});

test("cleanup transport verifies remote absence again after deletion before deleting local branch", async (t) => {
  const f = cleanupTransportFixture(t);
  f.afterCommand = (args, result) => {
    if (args[0] === "push" && result.status === 0) execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", f.upstream.ref, f.head]);
  };
  await assert.rejects(f.adapter().removeBranch(f.record), /(?:remote|upstream|absen|verif)/i);
  assert.equal(f.localPresent(), true); assert.equal(f.remoteHead(), f.head);
  assert.equal(f.calls.some((args) => args[0] === "update-ref" && args.includes("-d")), false);
});

test("cleanup transport refuses divergent or multiple push destinations before mutation", async (t) => {
  for (const multiple of [false, true]) await t.test(multiple ? "multiple push URLs" : "different push URL", async (t) => {
    const f = cleanupTransportFixture(t), key = `remote.${f.upstream.remote}.pushurl`;
    f.git("config", "--add", key, multiple ? f.upstream.remotePath : join(f.root, "different-remote.git"));
    if (multiple) f.git("config", "--add", key, f.upstream.remotePath);
    await assert.rejects(f.adapter().removeBranch(f.record), /(?:upstream|remote|push|destination|URL)/i);
    assert.equal(f.localPresent(), true); assert.equal(f.remoteHead(), f.head);
    assert.equal(f.calls.some((args) => args[0] === "push" || (args[0] === "update-ref" && args.includes("-d"))), false);
  });
});

test("cleanup transport refuses the Episode branch checked out in another worktree before mutation", async (t) => {
  const f = cleanupTransportFixture(t), foreign = join(f.root, "foreign-checkout");
  f.git("worktree", "add", "-q", foreign, f.branch);
  await assert.rejects(f.adapter().removeBranch(f.record), /branch in another worktree/i);
  assert.equal(existsSync(foreign), true); assert.equal(f.localPresent(), true); assert.equal(f.remoteHead(), f.head);
  assert.equal(f.calls.some((args) => args[0] === "push" || (args[0] === "update-ref" && args.includes("-d"))), false);
});

test("cleanup transport refuses a same-head symbolic Episode ref without deleting its main target", async (t) => {
  const f = cleanupTransportFixture(t);
  f.git("update-ref", "refs/heads/main", f.head);
  f.git("symbolic-ref", `refs/heads/${f.branch}`, "refs/heads/main");
  await assert.rejects(f.adapter().removeBranch(f.record), /symbolic|symref/i);
  assert.equal(f.git("rev-parse", "refs/heads/main"), f.head);
  assert.equal(f.git("symbolic-ref", `refs/heads/${f.branch}`), "refs/heads/main");
  assert.equal(f.remoteHead(), f.head);
  assert.equal(f.calls.some((args) => args[0] === "push" || (args[0] === "update-ref" && args.includes("-d"))), false);
});

test("cleanup transport uses a local compare-and-delete after remote absence", async (t) => {
  const f = cleanupTransportFixture(t);
  f.beforeCommand = (args) => {
    if (args[0] !== "update-ref" || !args.includes("-d")) return;
    assert.ok(args.includes("--no-deref"));
    assert.deepEqual(args.filter((arg) => arg !== "--no-deref"), ["update-ref", "-d", `refs/heads/${f.branch}`, f.head]);
    f.git("update-ref", `refs/heads/${f.branch}`, f.otherHead);
  };
  await assert.rejects(f.adapter().removeBranch(f.record), /branch.*(?:remov|delet)|(?:remov|delet).*branch/i);
  assert.equal(f.git("rev-parse", `refs/heads/${f.branch}`), f.otherHead);
  assert.equal(f.remoteHead(), undefined);
});

test("fresh cleanup adapters resolve changed branch remote and merge config without stale identity", async (t) => {
  const f = cleanupTransportFixture(t);
  assert.equal((await f.adapter().inspect(f.record)).upstream.remote, f.upstream.remote);
  const next = configureCleanupUpstream(f.root, f.branch, "refs/heads/another-ref", "second-delivery");
  t.after(() => rmSync(next.remotePath, { recursive: true, force: true }));
  const adapter = f.adapter();
  assert.deepEqual((await adapter.inspect(f.record)).upstream, { remote: next.remote, ref: next.ref, head: f.head });
  await adapter.removeBranch(f.record);
  assert.equal(f.remoteHead(next.remote, next.ref), undefined);
  assert.equal(f.remoteHead(), f.head, "previously configured remote must not be deleted");
  assert.equal(f.localPresent(), false);
});

test("cleanup ignores unrelated saved CWD histories after the owned root is absent", async (t) => {
  const f = cleanupTransportFixture(t);
  const path = join(f.root, "unrelated-saved.jsonl");
  writeFileSync(path, "preserve saved history\n");
  const saved = { sessionId: "unrelated", sessionFile: path, cwd: f.record.worktree, isSessionActive: false };
  const sessions = { async list() { return [{ ...saved }]; } };
  const adapter = new CliTaskEpisodeCleanupAdapter(f.root, f.head, { sessions });
  assert.equal((await adapter.inspect(f.record)).runtime, undefined);
  await adapter.removeUpstream(f.record);
  await adapter.removeBranch(f.record);
  assert.deepEqual(await adapter.inspect(f.record), {});
  assert.equal(readFileSync(path, "utf8"), "preserve saved history\n");
});

test("cleanup without its root still rejects live CWD and exact saved-identity collisions", async (t) => {
  const f = cleanupTransportFixture(t);
  const path = join(f.root, "foreign-saved.jsonl"); writeFileSync(path, "preserve\n");
  const unrelated = { sessionId: "unrelated", sessionFile: path, cwd: f.record.worktree, isSessionActive: false };
  for (const collision of [
    { ...unrelated, activeSessionId: "foreign-route" },
    { ...unrelated, sessionId: f.record.episodeId, cwd: f.root },
    { ...unrelated, sessionFile: f.record.episodeSessionFile, cwd: f.root },
  ]) {
    const sessions = { async list() { return [structuredClone(collision)]; } };
    const adapter = new CliTaskEpisodeCleanupAdapter(f.root, f.head, { sessions });
    await assert.rejects(adapter.inspect(f.record), /foreign or duplicate Prime Agent session identity/);
    assert.equal(readFileSync(path, "utf8"), "preserve\n");
    assert.equal(f.localPresent(), true);
    assert.equal(f.remoteHead(), f.head);
  }
});

test("cleanup preserves an unrelated session reusing the historical route", async (t) => {
  const f = cleanupTransportFixture(t);
  const foreignFile = join(f.root, "foreign.jsonl"); writeFileSync(foreignFile, "preserve\n");
  const foreign = { sessionId: "foreign", sessionFile: foreignFile, cwd: f.root,
    activeSessionId: f.record.episodeActiveSessionId, isSessionActive: true };
  const sessions = { async list() { return [structuredClone(foreign)]; } };
  const adapter = new CliTaskEpisodeCleanupAdapter(f.root, f.head, { sessions });
  assert.equal((await adapter.inspect(f.record)).runtime, undefined);
  await adapter.removeUpstream(f.record);
  await adapter.removeBranch(f.record);
  assert.deepEqual(await adapter.inspect(f.record), {});
  assert.equal(readFileSync(foreignFile, "utf8"), "preserve\n");
});

test("cleanup resolves a changed route only for the exact durable idle Episode", async (t) => {
  const f = cleanupTransportFixture(t);
  const sessionFile = f.record.episodeSessionFile; writeFileSync(sessionFile, "episode\n");
  const foreignFile = join(f.root, "foreign.jsonl"); writeFileSync(foreignFile, "preserve\n");
  const idle = { isSessionActive: false, isStreaming: false, isCompacting: false,
    sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null } };
  const rootRow = { ...idle, sessionId: f.record.episodeId, sessionFile, cwd: f.record.worktree,
    activeSessionId: "current-route" };
  const foreignRow = { ...idle, sessionId: "foreign", sessionFile: foreignFile, cwd: f.root,
    activeSessionId: f.record.episodeActiveSessionId };
  let rows = []; let stateOverride;
  const stateCalls = []; const mutations = [];
  const sessions = {
    async list() { return structuredClone(rows); },
    async getState(id) {
      stateCalls.push(id);
      return structuredClone(stateOverride ?? rows.find((row) => row.activeSessionId === id));
    },
    async kill(id) {
      mutations.push(["kill", id]);
      rows = rows.map((row) => row.activeSessionId === id ? { ...row, activeSessionId: undefined } : row);
    },
    async deleteSaved(path) {
      mutations.push(["delete", path]); unlinkSync(path);
      rows = rows.filter((row) => row.sessionFile !== path);
    },
  };
  const adapter = new CliTaskEpisodeCleanupAdapter(f.root, f.head, { sessions });
  for (const [label, invalidRows] of [
    ["missing root", [foreignRow]],
    ["missing root with explicit child ID", [{ ...foreignRow, parentSessionId: f.record.episodeId }]],
    ["missing root with explicit child file", [{ ...foreignRow, parentSessionPath: sessionFile }]],
    ["changed permanent ID", [{ ...rootRow, sessionId: "foreign" }]],
    ["changed session file", [{ ...rootRow, sessionFile: foreignFile }]],
    ["changed worktree", [{ ...rootRow, cwd: f.root }]],
    ["duplicate permanent identity", [rootRow, { ...rootRow, activeSessionId: "duplicate-route" }]],
    ["duplicate current route", [rootRow, { ...foreignRow, activeSessionId: "current-route" }]],
  ]) await t.test(label, async () => {
    rows = invalidRows;
    await assert.rejects(adapter.removeRuntime(f.record, "retain"), /Prime Agent session identity|untracked saved-session file|explicit descendant without its recorded root/);
  });
  await t.test("current route resolves to foreign state", async () => {
    rows = [rootRow, foreignRow]; stateOverride = { ...foreignRow, activeSessionId: "current-route" };
    await assert.rejects(adapter.removeRuntime(f.record, "retain"), /changed Prime Agent session identity/);
    stateOverride = undefined;
  });
  for (const [field, value] of [["isSessionActive", true], ["isStreaming", true],
    ["isCompacting", true], ["isSessionActive", undefined], ["sessionActions", undefined]]) {
    await t.test(`changed route retains idle proof: ${field}=${value}`, async () => {
      rows = [{ ...rootRow, [field]: value }, foreignRow];
      assert.equal((await adapter.inspect(f.record)).runtime.idle, false);
      await assert.rejects(adapter.removeRuntime(f.record, "retain"), /exact idle runtime/);
    });
  }
  assert.deepEqual(mutations, []);
  assert.equal(readFileSync(sessionFile, "utf8"), "episode\n");
  rows = [rootRow, foreignRow]; stateCalls.length = 0;
  assert.equal((await adapter.inspect(f.record)).runtime.idle, true);
  await adapter.removeRuntime(f.record, "retain");
  assert.deepEqual(new Set(stateCalls), new Set(["current-route"]));
  assert.deepEqual(mutations, [["kill", "current-route"], ["delete", sessionFile]]);
  assert.deepEqual(rows, [foreignRow]);
  assert.equal(readFileSync(foreignFile, "utf8"), "preserve\n");
  assert.equal(f.record.episodeActiveSessionId, "route");
  assert.equal((await adapter.inspect(f.record)).runtime, undefined);
});

test("production local cleanup adapter proves exact idle runtime, worktree, and unmerged branch removal", async () => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-host-"));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  execFileSync("git", ["-C", root, "config", "user.name", "Fixture"]);
  execFileSync("git", ["-C", root, "config", "user.email", "fixture@example.test"]);
  writeFileSync(join(root, "README.md"), "base\n");
  execFileSync("git", ["-C", root, "add", "README.md"]);
  execFileSync("git", ["-C", root, "commit", "-qm", "base"]);
  const base = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const worktree = join(dirname(root), `${root.split("/").pop()}-cleanup-wt-${Date.now()}`);
  execFileSync("git", ["-C", root, "worktree", "add", "-q", "-b", "episode-cleanup", worktree, base]);
  writeFileSync(join(worktree, "episode.txt"), "terminal\n");
  execFileSync("git", ["-C", worktree, "add", "episode.txt"]);
  execFileSync("git", ["-C", worktree, "commit", "-qm", "episode"]);
  const terminalHead = execFileSync("git", ["-C", worktree, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  configureCleanupUpstream(root, "episode-cleanup");
  const sessionFile = join(root, "episode.jsonl"); writeFileSync(sessionFile, "{}\n");
  let rows = [{ activeSessionId: "current-route", sessionId: "episode", sessionFile, cwd: worktree, isSessionActive: false, isStreaming: false, isCompacting: false, attachedClients: 0, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [] } }];
  const calls = []; let deleteAttempts = 0; let stateCwd = worktree;
  const sessions = {
    async list() { return rows.map((row) => ({ ...row })); },
    async getState() { return { ...rows[0], cwd: stateCwd, isStreaming: false, isCompacting: false, isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null } }; },
    async kill(id) { calls.push(["kill", id]); rows = rows.map(({ activeSessionId, ...row }) => row); },
    async deleteSaved(path) {
      calls.push(["delete", path]); deleteAttempts += 1;
      if (deleteAttempts === 1) throw new Error("synthetic uncertain delete");
      if (existsSync(path)) unlinkSync(path); rows = [];
    },
  };
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "local", ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: base, createdAt: "x", updatedAt: "x", worktree, branch: "episode-cleanup", head: base, episodeId: "episode", episodeSessionFile: sessionFile, episodeActiveSessionId: "route" });
  const adapter = new CliTaskEpisodeCleanupAdapter(root, terminalHead, { sessions });
  rows.push({ activeSessionId: "foreign-route", sessionId: "foreign", sessionFile: join(root, "foreign.jsonl"), cwd: worktree, isSessionActive: false });
  await assert.rejects(adapter.inspect(record), /foreign or duplicate Prime Agent session identity/);
  rows.pop();
  stateCwd = root;
  await assert.rejects(adapter.inspect(record), /changed Prime Agent session identity/);
  stateCwd = worktree;
  let snapshot = await adapter.inspect(record);
  assert.equal(snapshot.runtime.idle, true);
  assert.equal(snapshot.runtime.cwd, worktree);
  assert.equal(snapshot.worktree.head, terminalHead);
  assert.equal(snapshot.branch.head, terminalHead);
  await assert.rejects(adapter.removeRuntime(record, "retain"), /synthetic uncertain delete/);
  snapshot = await adapter.inspect(record);
  assert.equal(snapshot.runtime.idle, true);
  await adapter.removeRuntime(record, "retain");
  snapshot = await adapter.inspect(record);
  assert.equal(snapshot.runtime, undefined);
  assert.ok(snapshot.worktree); assert.ok(snapshot.branch);
  await adapter.removeUpstream(record);
  await adapter.removeWorktree(record);
  snapshot = await adapter.inspect(record);
  assert.equal(snapshot.worktree, undefined); assert.ok(snapshot.branch);
  await adapter.removeBranch(record);
  snapshot = await adapter.inspect(record);
  assert.deepEqual(snapshot, {});
  assert.deepEqual(calls, [["kill", "current-route"], ["delete", sessionFile], ["delete", sessionFile]]);
  assert.equal(record.episodeActiveSessionId, "route", "cleanup does not rewrite historical ownership routing");
});

test("cleanup retains ownership when an explicit child survives its missing root", async (t) => {
  for (const edge of ["parentSessionId", "parentSessionPath"]) await t.test(edge, async () => {
    const h = cleanupHarness("merged", { absent: ["runtime", "worktree", "branch"] });
    rmSync(h.f.worktree, { recursive: true, force: true });
    const original = structuredClone(h.record);
    const childFile = join(h.f.root, "surviving-child.jsonl"); writeFileSync(childFile, "{}\n");
    const child = { sessionId: "child", sessionFile: childFile, cwd: h.f.root, isSessionActive: true,
      [edge]: edge === "parentSessionId" ? h.record.episodeId : h.record.episodeSessionFile };
    const sessions = { async list() { return [child]; } };
    const runner = { run(_command, args) {
      if (args[0] === "check-ref-format") return { status: 0, stdout: "", stderr: "" };
      if (args[0] === "symbolic-ref") {
        assert.deepEqual(args, ["symbolic-ref", "--quiet", `refs/heads/${h.record.branch}`]);
        return { status: 1, stdout: "", stderr: "" };
      }
      if (args[0] === "config") {
        assert.equal(args[1], "--get-all");
        assert.ok([`branch.${h.record.branch}.remote`, `branch.${h.record.branch}.merge`].includes(args[2]));
        return { status: 0, stdout: args[2].endsWith(".remote") ? "delivery\n" : "refs/heads/published-episode\n", stderr: "" };
      }
      if (args[0] === "remote") {
        assert.ok([JSON.stringify(["remote", "get-url", "--all", "--", "delivery"]), JSON.stringify(["remote", "get-url", "--push", "--all", "--", "delivery"])].includes(JSON.stringify(args)));
        return { status: 0, stdout: "/isolated/fixture.git\n", stderr: "" };
      }
      if (args[0] === "ls-remote") {
        assert.deepEqual(args, ["ls-remote", "--refs", "--", "/isolated/fixture.git", "refs/heads/published-episode"]);
        return { status: 0, stdout: "", stderr: "" };
      }
      assert.deepEqual(args, ["show-ref", "--verify", "--quiet", `refs/heads/${h.record.branch}`]);
      return { status: 1, stdout: "", stderr: "" };
    } };
    const adapter = new CliTaskEpisodeCleanupAdapter(h.f.root, h.episodeHead, { sessions, runner, git: { worktrees: () => [] } });
    await assert.rejects(
      finalizeTaskEpisodeCleanup("PRIMECLAW-10.38", h.episodeHead, "merged", h.f.ctx, { ...h.deps, cleanup: adapter }),
      /explicit descendant without its recorded root/,
    );
    assert.deepEqual(h.record, original);
    assert.equal(existsSync(childFile), true);
    assert.equal(h.calls.some(([kind]) => kind.startsWith("remove-")), false);
  });
});

test("production cleanup adapter removes an exact idle runtime after worktree and branch are already absent", async () => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-runtime-only-"));
  const worktree = join(root, "absent-worktree");
  const sessionFile = join(root, "episode.jsonl"); writeFileSync(sessionFile, "{}\n");
  let rows = [{ sessionId: "episode", sessionFile, cwd: worktree, isSessionActive: false,
    isStreaming: false, isCompacting: false, sessionActions: { queuedCount: 0, steering: [], followUps: [] } }];
  const sessions = {
    async list() { return structuredClone(rows); },
    async deleteSaved(path) { assert.equal(path, sessionFile); unlinkSync(path); rows = []; },
  };
  const runner = { run(_command, args) {
    if (args[0] === "check-ref-format") return { status: 0, stdout: "", stderr: "" };
    if (args[0] === "symbolic-ref") {
      assert.deepEqual(args, ["symbolic-ref", "--quiet", "refs/heads/episode-cleanup"]);
      return { status: 1, stdout: "", stderr: "" };
    }
    if (args[0] === "config") {
      assert.equal(args[1], "--get-all");
      if (["branch.main.remote", "branch.main.merge"].includes(args[2])) {
        return { status: 1, stdout: "", stderr: "" };
      }
      assert.ok(["branch.episode-cleanup.remote", "branch.episode-cleanup.merge"].includes(args[2]));
      return { status: 0, stdout: args[2].endsWith(".remote") ? "delivery\n" : "refs/heads/published-episode\n", stderr: "" };
    }
    if (args[0] === "remote") {
      assert.ok([JSON.stringify(["remote", "get-url", "--all", "--", "delivery"]), JSON.stringify(["remote", "get-url", "--push", "--all", "--", "delivery"])].includes(JSON.stringify(args)));
      return { status: 0, stdout: "/isolated/fixture.git\n", stderr: "" };
    }
    if (args[0] === "ls-remote") {
      assert.deepEqual(args, ["ls-remote", "--refs", "--", "/isolated/fixture.git", "refs/heads/published-episode"]);
      return { status: 0, stdout: "", stderr: "" };
    }
    assert.deepEqual(args, ["show-ref", "--verify", "--quiet", "refs/heads/episode-cleanup"]);
    return { status: 1, stdout: "", stderr: "" };
  } };
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "local",
    ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: TASK_BASE,
    createdAt: "x", updatedAt: "x", worktree, branch: "episode-cleanup", head: TASK_BASE,
    episodeId: "episode", episodeSessionFile: sessionFile, episodeActiveSessionId: "route" });
  const adapter = new CliTaskEpisodeCleanupAdapter(root, TASK_BASE, { sessions, runner, git: { worktrees: () => [] } });
  assert.deepEqual(await adapter.inspect(record), { runtime: { cwd: worktree, idle: true } });
  await adapter.removeRuntime(record);
  assert.deepEqual(await adapter.inspect(record), {});
});

test("production cleanup adapter removes ID-only and path-only descendants without CWD or RLM ownership guesses", async () => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-descendants-"));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  execFileSync("git", ["-C", root, "config", "user.name", "Fixture"]);
  execFileSync("git", ["-C", root, "config", "user.email", "fixture@example.test"]);
  writeFileSync(join(root, "README.md"), "base\n");
  execFileSync("git", ["-C", root, "add", "README.md"]);
  execFileSync("git", ["-C", root, "commit", "-qm", "base"]);
  const base = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const worktree = join(dirname(root), `${root.split("/").pop()}-wt`);
  execFileSync("git", ["-C", root, "worktree", "add", "-q", "-b", "episode-descendants", worktree, base]);
  const sessionFile = join(root, "episode.jsonl"); writeFileSync(sessionFile, "{}\n");
  configureCleanupUpstream(root, "episode-descendants");
  const childFiles = Array.from({ length: 6 }, (_, index) => join(root, `child-${index + 1}.jsonl`));
  for (const path of childFiles) writeFileSync(path, "{}\n");
  const parentAlias = join(root, "parent-alias.jsonl"); symlinkSync(sessionFile, parentAlias);
  let rows = [
    { activeSessionId: "route", sessionId: "episode", sessionFile, cwd: worktree, lifecycle: "live", activity: "idle", runtimeKind: "top-level", isSessionActive: false, isStreaming: false, isCompacting: false, attachedClients: 0, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [] } },
    ...childFiles.map((path, index) => ({ sessionId: `child-${index + 1}`, sessionFile: path,
      // Neither working directory nor RLM metadata establishes session ownership.
      ...(index === 0 ? { cwd: root, runtimeKind: "top-level", rlmDepth: 99 } : {}),
      lifecycle: index === 5 ? "archived" : "live", activity: "idle",
      isSessionActive: false, isStreaming: false, isCompacting: false, attachedClients: 0,
      unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [] },
      ...(index < 3 ? { parentSessionId: "episode" } : { parentSessionPath: index === 5 ? parentAlias : sessionFile }),
      ...(index === 3 ? { activeSessionId: "child-route" } : {}),
    })),
  ];
  rows[0].parentSessionId = "conversation";
  const siblingFile = join(root, "possible-sibling.jsonl"); writeFileSync(siblingFile, "{}\n");
  rows.push({ sessionId: "possible-sibling", sessionFile: siblingFile, cwd: root, parentSessionId: "conversation" });
  const calls = [];
  const sessions = {
    async list() { return rows.map((row) => structuredClone(row)); },
    async getState(activeSessionId) {
      const row = rows.find((entry) => entry.activeSessionId === activeSessionId);
      return { ...structuredClone(row), isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, sessionActions: { ...row.sessionActions, active: null } };
    },
    async kill(activeSessionId) { calls.push(["kill", activeSessionId]); rows = rows.map((row) => row.activeSessionId === activeSessionId ? Object.fromEntries(Object.entries(row).filter(([key]) => key !== "activeSessionId")) : row); },
    async deleteSaved(path) { calls.push(["delete", path]); if (existsSync(path)) unlinkSync(path); rows = rows.filter((row) => row.sessionFile !== path); },
  };
  // Saved histories can retain this CWD after their runtimes and parents are gone.
  // They are not owned descendants and must survive cleanup outside the worktree.
  const savedFiles = [join(root, "unrelated-saved.jsonl"), join(root, "orphan-saved.jsonl")];
  for (const path of savedFiles) writeFileSync(path, "saved history\n");
  rows.push(
    { sessionId: "unrelated-saved", sessionFile: savedFiles[0], cwd: worktree, isSessionActive: false },
    { sessionId: "orphan-saved", sessionFile: savedFiles[1], cwd: worktree, isSessionActive: false,
      parentSessionPath: join(root, "already-removed-parent.jsonl") },
  );
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "local", ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: base, createdAt: "x", updatedAt: "x", worktree, branch: "episode-descendants", head: base, episodeId: "episode", episodeSessionFile: sessionFile, episodeActiveSessionId: "route" });
  const adapter = new CliTaskEpisodeCleanupAdapter(root, base, { sessions });
  assert.equal((await adapter.inspect(record)).runtime.idle, true);
  await adapter.removeRuntime(record, "retain");
  assert.equal((await adapter.inspect(record)).runtime, undefined);
  assert.deepEqual(calls.filter(([kind]) => kind === "kill"), [["kill", "child-route"], ["kill", "route"]]);
  const deleted = calls.filter(([kind]) => kind === "delete").map(([, path]) => path);
  assert.equal(deleted.at(-1), sessionFile);
  assert.deepEqual(new Set(deleted.slice(0, -1)), new Set(childFiles));
  assert.equal(existsSync(siblingFile), true);
  assert.deepEqual(rows.map((row) => row.sessionId), ["possible-sibling", "unrelated-saved", "orphan-saved"]);
  await adapter.removeUpstream(record);
  await adapter.removeWorktree(record);
  await adapter.removeBranch(record);
  assert.deepEqual(await adapter.inspect(record), {});
  for (const path of savedFiles) assert.equal(readFileSync(path, "utf8"), "saved history\n");
});

test("production cleanup adapter removes nested descendants deepest-first and resumes exact partial deletion", async () => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-nested-"));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  execFileSync("git", ["-C", root, "config", "user.name", "Fixture"]);
  execFileSync("git", ["-C", root, "config", "user.email", "fixture@example.test"]);
  writeFileSync(join(root, "README.md"), "base\n"); execFileSync("git", ["-C", root, "add", "README.md"]); execFileSync("git", ["-C", root, "commit", "-qm", "base"]);
  const base = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const worktree = join(dirname(root), `${root.split("/").pop()}-wt`); execFileSync("git", ["-C", root, "worktree", "add", "-q", "-b", "episode-nested", worktree, base]);
  configureCleanupUpstream(root, "episode-nested");
  const sessionFile = join(root, "episode.jsonl"), childFile = join(root, "child.jsonl"), grandchildFile = join(root, "grandchild.jsonl");
  for (const path of [sessionFile, childFile, grandchildFile]) writeFileSync(path, "{}\n");
  const idle = { lifecycle: "live", activity: "idle", isSessionActive: false, isStreaming: false, isCompacting: false, attachedClients: 0, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [] } };
  let rows = [
    { ...idle, activeSessionId: "route", sessionId: "episode", sessionFile, cwd: worktree, runtimeKind: "top-level", rlmDepth: 0 },
    { ...idle, sessionId: "child", sessionFile: childFile, cwd: root, parentSessionId: "episode" },
    { ...idle, sessionId: "grandchild", sessionFile: grandchildFile, parentSessionPath: childFile },
  ];
  const calls = []; let childDeleteAttempts = 0;
  const sessions = {
    async list() { return rows.map((row) => structuredClone(row)); },
    async getState(activeSessionId) { const row = rows.find((entry) => entry.activeSessionId === activeSessionId); return { ...structuredClone(row), isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, sessionActions: { ...row.sessionActions, active: null } }; },
    async kill(activeSessionId) { calls.push(["kill", activeSessionId]); rows = rows.map((row) => row.activeSessionId === activeSessionId ? Object.fromEntries(Object.entries(row).filter(([key]) => key !== "activeSessionId")) : row); },
    async deleteSaved(path) {
      calls.push(["delete", path]);
      if (path === childFile && childDeleteAttempts++ === 0) throw new Error("synthetic child deletion failure");
      if (existsSync(path)) unlinkSync(path); rows = rows.filter((row) => row.sessionFile !== path);
    },
  };
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "local", ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: base, createdAt: "x", updatedAt: "x", worktree, branch: "episode-nested", head: base, episodeId: "episode", episodeSessionFile: sessionFile, episodeActiveSessionId: "route" });
  const adapter = new CliTaskEpisodeCleanupAdapter(root, base, { sessions });
  await assert.rejects(adapter.removeRuntime(record, "retain"), /synthetic child deletion failure/);
  assert.equal(existsSync(grandchildFile), false); assert.equal(existsSync(childFile), true); assert.equal(existsSync(sessionFile), true);
  assert.equal((await adapter.inspect(record)).runtime.idle, true);
  await adapter.removeRuntime(record, "retain");
  assert.equal((await adapter.inspect(record)).runtime, undefined);
  assert.deepEqual(calls.filter(([kind]) => kind === "delete").map(([, path]) => path), [grandchildFile, childFile, childFile, sessionFile]);
});

test("production cleanup adapter blocks busy, foreign, and ambiguous descendants before mutation", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-collisions-"));
  execFileSync("git", ["init", "-q", "-b", "main", root]); execFileSync("git", ["-C", root, "config", "user.name", "Fixture"]); execFileSync("git", ["-C", root, "config", "user.email", "fixture@example.test"]);
  writeFileSync(join(root, "README.md"), "base\n"); execFileSync("git", ["-C", root, "add", "README.md"]); execFileSync("git", ["-C", root, "commit", "-qm", "base"]);
  const base = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const worktree = join(dirname(root), `${root.split("/").pop()}-wt`); execFileSync("git", ["-C", root, "worktree", "add", "-q", "-b", "episode-collisions", worktree, base]);
  configureCleanupUpstream(root, "episode-collisions");
  const sessionFile = join(root, "episode.jsonl"), childFile = join(root, "child.jsonl"), foreignFile = join(root, "foreign.jsonl");
  for (const path of [sessionFile, childFile, foreignFile]) writeFileSync(path, "{}\n");
  const idle = { lifecycle: "live", activity: "idle", isSessionActive: false, isStreaming: false, isCompacting: false, attachedClients: 0, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [] } };
  const rootRow = { ...idle, activeSessionId: "route", sessionId: "episode", sessionFile, cwd: worktree, runtimeKind: "top-level", rlmDepth: 0 };
  const childRow = { ...idle, sessionId: "child", sessionFile: childFile, cwd: worktree, runtimeKind: "subagent", rlmDepth: 1, parentSessionId: "episode", parentSessionPath: sessionFile, rlmChildId: "sub-child" };
  let rows = []; const mutations = []; let listOverride;
  const sessions = {
    async list() {
      const listed = rows.map((row) => structuredClone(row));
      return listOverride ? listOverride(listed) : listed;
    },
    async getState(activeSessionId) {
      const row = rows.find((entry) => entry.activeSessionId === activeSessionId);
      const state = Object.fromEntries(Object.entries(structuredClone(row)).filter(([key]) => !["hasActiveHeartbeat", "hasRegisteredHeartbeat", "hasRegisteredCronJob"].includes(key)));
      return { ...state, isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, sessionActions: { ...row.sessionActions, active: null } };
    },
    async kill(id) { mutations.push(["kill", id]); }, async deleteSaved(path) { mutations.push(["delete", path]); },
  };
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "local", ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: base, createdAt: "x", updatedAt: "x", worktree, branch: "episode-collisions", head: base, episodeId: "episode", episodeSessionFile: sessionFile, episodeActiveSessionId: "route" });
  const adapter = new CliTaskEpisodeCleanupAdapter(root, base, { sessions });
  await t.test("busy descendant", async () => {
    rows = [rootRow, { ...childRow, isStreaming: true }];
    assert.equal((await adapter.inspect(record)).runtime.idle, false);
    await assert.rejects(adapter.removeRuntime(record, "retain"), /exact idle runtime/);
  });
  for (const flag of ["hasActiveHeartbeat", "hasRegisteredHeartbeat", "hasRegisteredCronJob"]) {
    await t.test(`routed root preserves list-reported ${flag}`, async () => {
      rows = [{ ...rootRow, [flag]: true }, childRow];
      assert.equal((await adapter.inspect(record)).runtime.idle, false);
      await assert.rejects(adapter.removeRuntime(record, "retain"), /exact idle runtime/);
    });
    await t.test(`routed descendant preserves list-reported ${flag}`, async () => {
      rows = [rootRow, { ...childRow, activeSessionId: "child-route", [flag]: true }];
      assert.equal((await adapter.inspect(record)).runtime.idle, false);
      await assert.rejects(adapter.removeRuntime(record, "retain"), /exact idle runtime/);
    });
  }
  await t.test("foreign same-worktree live runtime", async () => {
    rows = [rootRow, { ...idle, activeSessionId: "foreign-route", sessionId: "foreign", sessionFile: foreignFile, cwd: worktree, runtimeKind: "top-level" }];
    await assert.rejects(adapter.inspect(record), /foreign or duplicate Prime Agent session identity/);
  });
  await t.test("partial parent identity", async () => {
    rows = [rootRow, { ...childRow, parentSessionPath: foreignFile }];
    await assert.rejects(adapter.inspect(record), /ambiguous Prime Agent descendant parent chain/);
  });
  await t.test("present mismatched parent ID cannot be overridden by an exact path", async () => {
    rows = [rootRow, { ...childRow, parentSessionId: "wrong-parent" }];
    await assert.rejects(adapter.inspect(record), /ambiguous Prime Agent descendant parent chain/);
  });
  await t.test("routed descendant can use only its explicit parent path", async () => {
    rows = [rootRow, { ...childRow, activeSessionId: "child-route", parentSessionId: undefined }];
    assert.equal((await adapter.inspect(record)).runtime.idle, true);
  });
  await t.test("path-only descendant does not depend on RLM depth", async () => {
    rows = [rootRow, { ...childRow, parentSessionId: undefined, rlmDepth: 2 }];
    assert.equal((await adapter.inspect(record)).runtime.idle, true);
  });
  for (const [field, value] of [["isSessionActive", true], ["isSessionActive", undefined],
    ["isStreaming", undefined], ["isCompacting", undefined], ["sessionActions", undefined]]) {
    await t.test(`owned descendant without idle proof: ${field}=${value}`, async () => {
      rows = [rootRow, { ...childRow, [field]: value }];
      assert.equal((await adapter.inspect(record)).runtime.idle, false);
      await assert.rejects(adapter.removeRuntime(record, "retain"), /Episode has not completed its work/);
    });
  }
  await t.test("active root blocks before mutation", async () => {
    rows = [{ ...rootRow, isSessionActive: true }, childRow];
    await assert.rejects(adapter.removeRuntime(record, "retain"), /Episode has not completed its work/);
  });
  await t.test("duplicate explicit child identity blocks before mutation", async () => {
    rows = [rootRow, childRow, { ...childRow, sessionFile: foreignFile }];
    await assert.rejects(adapter.removeRuntime(record, "retain"), /foreign or duplicate Prime Agent session identity/);
  });
  await t.test("path-only descendant route must resolve to the same identity before deletion", async () => {
    rows = [rootRow, { ...childRow, parentSessionId: undefined }];
    listOverride = (listed) => listed.map((row) => row.sessionId === "child"
      ? { ...row, activeSessionId: "late-route" } : row);
    const state = sessions.getState;
    sessions.getState = async (id) => id === "late-route"
      ? { ...childRow, activeSessionId: id, sessionFile: foreignFile } : state(id);
    await assert.rejects(adapter.removeRuntime(record, "retain"), /changed Prime Agent session identity/);
    sessions.getState = state;
    listOverride = undefined;
  });
  assert.deepEqual(mutations, []);
});

test("production cleanup adapter fails closed when a saved-session file is missing from daemon inventory", async () => {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-untracked-"));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  execFileSync("git", ["-C", root, "config", "user.name", "Fixture"]);
  execFileSync("git", ["-C", root, "config", "user.email", "fixture@example.test"]);
  writeFileSync(join(root, "README.md"), "base\n"); execFileSync("git", ["-C", root, "add", "."]); execFileSync("git", ["-C", root, "commit", "-qm", "base"]);
  const head = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const worktree = join(dirname(root), `${root.split("/").pop()}-wt`); execFileSync("git", ["-C", root, "worktree", "add", "-q", "-b", "episode-untracked", worktree, head]);
  configureCleanupUpstream(root, "episode-untracked");
  const sessionFile = join(root, "untracked.jsonl"); writeFileSync(sessionFile, "{}\n");
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "local", ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: head, createdAt: "x", updatedAt: "x", worktree, branch: "episode-untracked", head, episodeId: "episode", episodeSessionFile: sessionFile, episodeActiveSessionId: "route" });
  const sessions = { async list() { return []; }, async getState() { throw new Error("unused"); } };
  const adapter = new CliTaskEpisodeCleanupAdapter(root, head, { sessions });
  await assert.rejects(adapter.inspect(record), /untracked saved-session file/);
});


function productionOrcaCleanupFixture(t, removal = "success", removeLocalBranch = true, upstreamDisposition = "delete", withSubmodule = false) {
  const root = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-orca-"));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  execFileSync("git", ["-C", root, "config", "user.name", "Fixture"]); execFileSync("git", ["-C", root, "config", "user.email", "fixture@example.test"]);
  writeFileSync(join(root, "README.md"), "base\n"); execFileSync("git", ["-C", root, "add", "."]); execFileSync("git", ["-C", root, "commit", "-qm", "base"]);
  const base = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const worktree = join(dirname(root), `${root.split("/").pop()}-wt`); execFileSync("git", ["-C", root, "worktree", "add", "-q", "-b", "episode-orca", worktree, base]);
  writeFileSync(join(worktree, "episode.txt"), "head\n"); execFileSync("git", ["-C", worktree, "add", "."]); execFileSync("git", ["-C", worktree, "commit", "-qm", "episode"]);
  if (withSubmodule) {
    const submodule = mkdtempSync(join(tmpdir(), "prime-claw-cleanup-submodule-"));
    t.after(() => rmSync(submodule, { recursive: true, force: true }));
    execFileSync("git", ["init", "-q", submodule]);
    execFileSync("git", ["-C", submodule, "config", "user.name", "Fixture"]); execFileSync("git", ["-C", submodule, "config", "user.email", "fixture@example.test"]);
    writeFileSync(join(submodule, "data.txt"), "fixture\n"); execFileSync("git", ["-C", submodule, "add", "."]); execFileSync("git", ["-C", submodule, "commit", "-qm", "submodule"]);
    execFileSync("git", ["-C", worktree, "-c", "protocol.file.allow=always", "submodule", "add", "-q", submodule, "fixture-module"]);
    execFileSync("git", ["-C", worktree, "commit", "-qm", "initialized submodule"]);
  }
  const head = execFileSync("git", ["-C", worktree, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const upstream = configureCleanupUpstream(root, "episode-orca");
  t.after(() => {
    rmSync(worktree, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
    rmSync(upstream.remotePath, { recursive: true, force: true });
  });
  const sessionFile = join(root, "orca.jsonl"); writeFileSync(sessionFile, "{}\n");
  let sessionRows = [{ activeSessionId: "route", sessionId: "episode", sessionFile, cwd: worktree, isSessionActive: false, isStreaming: false, isCompacting: false, attachedClients: 0, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [] } }];
  let terminalPresent = true, worktreePresent = true; const calls = [];
  const sessions = {
    async list() { return sessionRows.map((row) => ({ ...row })); },
    async getState() { return { ...sessionRows[0], isStreaming: false, isCompacting: false, isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false, unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null } }; },
    async kill() { sessionRows = sessionRows.map(({ activeSessionId, ...row }) => row); },
    async deleteSaved() { unlinkSync(sessionFile); sessionRows = []; },
  };
  const runner = { run(command, args, options = {}) {
    if (command === "git") {
      try { return { stdout: execFileSync("git", args, { cwd: options.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "", status: 0 }; }
      catch (error) { return { stdout: String(error.stdout ?? ""), stderr: String(error.stderr ?? error), status: Number.isInteger(error.status) ? error.status : 1 }; }
    }
    assert.equal(command, "orca"); calls.push(args);
    const failed = () => ({ stdout: JSON.stringify({ ok: false, error: { message: "post-removal inspection failed" } }), stderr: "", status: 1 });
    const removalAttempted = calls.some((call) => call[0] === "worktree" && call[1] === "rm");
    const ok = (result) => ({ stdout: JSON.stringify({ ok: true, result }), stderr: "", status: 0 });
    if (args[0] === "worktree" && args[1] === "show") {
      if (removalAttempted && removal === "observation-error") return failed();
      if (!worktreePresent) return { stdout: JSON.stringify({ ok: false, error: { code: "selector_not_found", message: "missing" } }), stderr: "", status: 1 };
      const identity = removalAttempted && removal === "foreign" ? "foreign" : "identity";
      const observedHead = removalAttempted && removal === "changed" ? base : head;
      return ok({ worktree: { id: "wt", identity: { key: identity }, path: worktree, branch: "refs/heads/episode-orca", head: observedHead, projectHostSetupId: "setup" } });
    }
    if (args[0] === "terminal" && args[1] === "list") return ok({ terminals: terminalPresent ? [
      { handle: "fallback", worktreeId: "wt", worktreePath: worktree, agentIdentity: "shell" },
      { handle: "term", worktreeId: "wt", worktreePath: worktree, agentIdentity: "prime-agent" },
    ] : [] });
    if (args[0] === "terminal" && args[1] === "close") { terminalPresent = false; return ok({ closed: true }); }
    if (args[0] === "worktree" && args[1] === "rm") {
      assert.equal(args.includes("--force"), false); assert.equal(args.includes("--delete-branch"), false); assert.ok(args.includes("--json"));
      assert.equal(execFileSync("git", ["-C", root, "ls-remote", "--refs", "--", "delivery", "refs/heads/episode-orca"], { encoding: "utf8" }).trim(), upstreamDisposition === "retain" ? `${head}\trefs/heads/episode-orca` : "");
      if (["present", "foreign", "changed", "observation-error"].includes(removal)) return failed();
      execFileSync("git", ["-C", root, "worktree", "remove", "--", worktree]);
      if (removeLocalBranch) execFileSync("git", ["-C", root, "branch", "-D", "episode-orca"]);
      terminalPresent = false;
      worktreePresent = removal === "partial";
      return removal === "success" ? ok({ removed: true }) : failed();
    }
    throw new Error(`unexpected Orca command ${args.join(" ")}`);
  } };
  const record = parseEpisodeOwnership({ version: 2, status: "active", operationId: "op", engine: "orca", ownerSessionId: "owner", taskId: "PRIMECLAW-1", taskPath: "backlog/tasks/task.md", baseRef: base, createdAt: "x", updatedAt: "x", projectSetupId: "setup", worktreeId: "wt", worktreeIdentity: "identity", worktree, branch: "episode-orca", head: base, episodeId: "episode", episodeSessionFile: sessionFile, episodeActiveSessionId: "route", terminalHandle: "term", terminalHandles: ["fallback", "term"] });
  const adapter = new CliTaskEpisodeCleanupAdapter(root, head, { sessions, runner });
  return { root, worktree, head, record, adapter, calls, runner, sessions, upstream };
}

test("production Orca cleanup adapter nonforce-removes only an exact verified-clean terminal-bearing worktree", async (t) => {
  const { root, worktree, head, record, adapter, calls } = productionOrcaCleanupFixture(t);
  assert.ok((await adapter.inspect(record)).runtime);
  await adapter.removeRuntime(record, "retain");
  await adapter.removeUpstream(record);
  const mutations = () => calls.filter((args) => (args[0] === "worktree" && args[1] === "rm") || (args[0] === "terminal" && args[1] === "close"));
  writeFileSync(join(worktree, "dirty.txt"), "must survive refusal\n");
  await assert.rejects(adapter.removeWorktree(record), /clean worktree|dirty/i);
  assert.deepEqual(mutations(), []);
  assert.equal(existsSync(join(worktree, "dirty.txt")), true);
  unlinkSync(join(worktree, "dirty.txt"));
  await assert.rejects(adapter.removeWorktree({ ...record, worktreeIdentity: "foreign-identity" }), /(?:foreign|changed).*worktree/i);
  assert.deepEqual(mutations(), []);
  await assert.rejects(adapter.removeWorktree({ ...record, projectSetupId: "foreign-setup" }), /foreign Orca worktree identity/);
  assert.deepEqual(mutations(), []);
  assert.equal(existsSync(worktree), true);
  await adapter.removeWorktree(record);
  assert.deepEqual(await adapter.inspect(record), {}, "same invocation verifies native Orca branch/config deletion using resolved upstream");
  assert.equal(calls.some((args) => args[0] === "terminal" && args[1] === "close"), false);
  const remove = calls.find((args) => args[0] === "worktree" && args[1] === "rm");
  assert.ok(remove.includes("id:wt"));
  assert.equal(remove.includes("--force"), false); assert.equal(remove.includes("--delete-branch"), false);
});



function orcaCleanupFinalization(f, upstreamDisposition) {
  const { root, record, adapter, head } = f;
  const foreign = { ...record, ownerSessionId: "foreign-owner", taskId: "PRIMECLAW-2", taskPath: "backlog/tasks/foreign.md",
    operationId: "foreign-op", worktree: join(root, "foreign"), branch: "foreign", worktreeId: "foreign-wt",
    worktreeIdentity: "foreign-identity", episodeId: "foreign-episode", episodeSessionFile: join(root, "foreign.jsonl"),
    episodeActiveSessionId: "foreign-route", terminalHandle: "foreign-terminal", terminalHandles: ["foreign-terminal"] };
  writeEpisodeOwnership(root, record);
  writeEpisodeOwnership(root, foreign);
  const owners = () => JSON.parse(readFileSync(join(root, ".prime-claw", "ownership.json"), "utf8")).owners;
  const ctx = { cwd: root, sessionManager: {
    getSessionId: () => record.ownerSessionId, getSessionFile: () => join(root, "owner.jsonl"), getHeader: () => ({ rlmDepth: 0 }),
  } };
  const deps = {
    cleanup: adapter, upstreamDisposition,
    cleanupGit: {
      repositoryRoot: () => root, branch: () => "main", head: () => head, upstreamHead: () => head,
      assertCleanWorktree() {},
      isAncestor(_root, ancestor, descendant) { return [record.baseRef, head].includes(ancestor) && descendant === head; },
    },
    taskResolver: () => taskSelection({ root }, { taskId: record.taskId, status: "Done",
      taskPathRelative: record.taskPath, taskPath: join(root, record.taskPath) }),
  };
  return { owners, foreign, deps, ctx, finalize: () => finalizeTaskEpisodeCleanup(record.taskId, head, "merged", ctx, deps) };
}

test("registered cleanup accepts canonical repository aliases and subdirectories", async (t) => {
  for (const context of ["alias", "subdirectory"]) await t.test(context, async (t) => {
    const f = productionOrcaCleanupFixture(t);
    const h = orcaCleanupFinalization(f);
    const foreignBefore = h.owners()[h.foreign.ownerSessionId];
    const cwd = context === "alias" ? `${f.root}-alias` : join(f.root, "ordinary-subdirectory");
    if (context === "alias") {
      symlinkSync(f.root, cwd, "dir");
      t.after(() => rmSync(cwd, { force: true }));
    } else mkdirSync(cwd);
    const git = new CliTaskEpisodeCleanupGit();
    assert.notEqual(cwd, f.root);
    assert.equal(git.repositoryRoot(cwd), f.root);
    const guideRoot = join(f.root, "plugin");
    mkdirSync(join(guideRoot, "skills", "prime-claw-oversee-episode"), { recursive: true });
    writeFileSync(join(guideRoot, "skills", "prime-claw-oversee-episode", "SKILL.md"), "TERMINAL POLICY");
    const tools = new Map();
    createReviewedPlanExtension({ guideRoot, taskCleanup: f.adapter,
      taskCleanupGit: { ...h.deps.cleanupGit, repositoryRoot: cwd => git.repositoryRoot(cwd), branch: root => git.branch(root) },
      taskResolver: h.deps.taskResolver,
    })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {}, sendMessage() {},
      sendUserMessage() { throw new Error("cleanup must not queue work"); } });
    const result = await tools.get("finalize_task_episode").execute("cleanup", {
      taskId: f.record.taskId, episodeHead: f.head, outcome: "merged",
    }, undefined, undefined, { ...h.ctx, cwd });
    assert.equal(result.isError, undefined, result.content[0].text);
    assert.equal(result.details.result.ownershipRemoved, true);
    assert.equal(h.owners()[f.record.ownerSessionId], undefined);
    assert.deepEqual(h.owners()[h.foreign.ownerSessionId], foreignBefore);
    assert.equal(existsSync(f.worktree), false);
    assert.equal(existsSync(f.record.episodeSessionFile), false);
    assert.deepEqual(await f.adapter.inspect(f.record), {});
  });
});

test("production Orca cleanup preserves delete-then-nonzero as a failure with fresh observations", async (t) => {
  for (const removeLocalBranch of [true, false]) await t.test(`Orca also removes branch/config: ${removeLocalBranch}`, async (t) => {
    const f = productionOrcaCleanupFixture(t, "removed-error", removeLocalBranch);
    const h = orcaCleanupFinalization(f), before = h.owners();
    await assert.rejects(h.finalize(), (error) => {
      assert.match(error.message, /Orca worktree removal failed/);
      assert.equal(error.providerTaskObservation.cleanupFailure.stage, "worktree-removal");
      assert.equal(error.providerTaskObservation.resources.worktree, undefined);
      assert.equal(Boolean(error.providerTaskObservation.resources.branch), !removeLocalBranch);
      return true;
    });
    assert.deepEqual(h.owners(), before);
    assert.equal(existsSync(f.worktree), false);
    assert.equal(f.calls.filter((args) => args[0] === "worktree" && args[1] === "rm").length, 1, "no removal retry");
    if (removeLocalBranch) await assert.rejects(
      new CliTaskEpisodeCleanupAdapter(f.root, f.head, { sessions: f.sessions, runner: f.runner }).inspect(f.record),
      /cannot prove the exact configured upstream identity/, "no persisted upstream recovery metadata",
    );
  });
});

test("production Orca cleanup retains ownership when nonzero removal does not prove exact absence", async (t) => {
  for (const removal of ["present", "changed", "foreign", "partial", "observation-error"]) await t.test(removal, async (t) => {
    const f = productionOrcaCleanupFixture(t, removal, false);
    const h = orcaCleanupFinalization(f);
    const before = h.owners();
    await assert.rejects(h.finalize(), /Orca worktree removal failed|changed Orca worktree head|foreign Orca worktree|partially removed worktree|Orca worktree lookup failed/);
    assert.deepEqual(h.owners(), before);
    assert.equal(execFileSync("git", ["-C", f.root, "rev-parse", "refs/heads/episode-orca"], { encoding: "utf8" }).trim(), f.head, "no follow-on branch deletion");
    assert.equal(existsSync(f.worktree), removal !== "partial");
    assert.equal(f.calls.filter((args) => args[0] === "worktree" && args[1] === "rm").length, 1, "no removal retry");
  });
});

test("Prime cleanup host uses supported kill and delete_saved_session daemon commands", async () => {
  const commands = [];
  const client = {
    async request(command) {
      commands.push(command);
      if (command.type === "kill") return { success: true, data: {} };
      if (command.type === "delete_saved_session") return { success: true, data: { ok: true, method: "unlink" } };
      throw new Error(`unexpected ${command.type}`);
    },
    close() {},
  };
  const publisher = new PrimeSessionPublisher(client);
  await publisher.kill("route");
  await publisher.deleteSaved("/tmp/episode.jsonl");
  assert.deepEqual(commands, [
    { type: "kill", activeSessionId: "route" },
    { type: "delete_saved_session", sessionPath: "/tmp/episode.jsonl" },
  ]);
  const failed = new PrimeSessionPublisher({ async request() { return { success: true, data: { ok: false, error: "refused" } }; }, close() {} });
  await assert.rejects(failed.deleteSaved("/tmp/episode.jsonl"), /refused/);
});


test("active task Episode continuity proves exact idle durable route and rejects missing or busy runtime", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-continuity-")));
  const worktree = join(root, "episode"); mkdirSync(worktree);
  const sessionFile = join(root, "episode.jsonl"); writeFileSync(sessionFile, "{}\n");
  const record = parseEpisodeOwnership({
    version: 2, status: "active", operationId: "operation-continuity", engine: "local",
    ownerSessionId: "owner-continuity", taskId: "TASK-1", taskPath: "backlog/tasks/task-1.md",
    baseRef: "a".repeat(40), createdAt: "2026-10-27T00:00:00.000Z", updatedAt: "2026-10-27T00:00:00.000Z",
    worktree, branch: "episode/continuity", head: "b".repeat(40), episodeId: "episode-continuity",
    episodeSessionFile: sessionFile, episodeActiveSessionId: "old-route",
  });
  const git = { worktrees: () => [{ path: worktree, branch: record.branch }] };
  const filesystem = { exists: () => true, hasActiveLegacyPlanFiles: () => true, promoteBundle() {}, removeWorktree() {} };
  const idleState = {
    activeSessionId: "new-route", sessionId: record.episodeId, sessionFile,
    isSessionActive: false, isStreaming: false, isCompacting: false, isBashRunning: false,
    isRunningTools: false, hasRunningRlmChildren: false, unfinishedActionCount: 0,
    sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null },
  };
  const summary = { sessionId: record.episodeId, sessionFile, cwd: worktree, activeSessionId: "new-route", isSessionActive: false, isStreaming: false, isCompacting: false, queuedCount: 0 };
  const publisher = {
    list: async () => [summary],
    async getState(route) { assert.equal(route, "new-route"); return idleState; },
    close() {},
  };
  const verify = (publisherOverrides = {}) => verifyActiveTaskEpisodeContinuity(root, [record], {
    git, filesystem, publisher: { ...publisher, ...publisherOverrides },
  });
  try {
    assert.deepEqual(await verify(), [{ ownerSessionId: record.ownerSessionId, expectedPreviousEpisodeActiveSessionId: "old-route", verifiedCurrentEpisodeActiveSessionId: "new-route" }]);
    await assert.rejects(() => verify({ list: async () => [] }), /one durable Episode session/);
    await assert.rejects(() => verify({ list: async () => [{ ...summary, activeSessionId: undefined }] }), /no current route/);
    await assert.rejects(() => verify({ list: async () => [summary, { sessionId: "other", activeSessionId: "old-route" }] }), /previous runtime route remains live/);
    await assert.rejects(() => verify({ getState: async () => ({ ...idleState, activeSessionId: "wrong-route" }) }), /does not match the durable owned identity/);
    await assert.rejects(() => verify({ list: async () => [{ ...summary, isSessionActive: true }] }), /idle Episode summary/);
    await assert.rejects(() => verify({ getState: async () => ({ ...idleState, isRunningTools: true }) }), /not quiescent/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("active task Episode continuity ignores unrelated Orca shells but requires every owned handle", async (t) => {
  const f = harness({ list: (_count, session) => [session] });
  t.after(() => rmSync(f.root, { recursive: true, force: true }));
  const [primary] = await f.orca.listTerminals();
  const secondary = { ...primary, handle: "second-owned-terminal" };
  const shell = { ...primary, handle: "unrelated-shell", agentIdentity: undefined };
  const record = activeBeadsTaskRecord(f, {
    engine: "orca", worktreeId: f.wt.id, worktreeIdentity: f.wt.identity,
    projectSetupId: f.wt.projectSetupId, terminalHandle: primary.handle,
  });
  const multiHandleRecord = parseEpisodeOwnership({ ...record, terminalHandles: [primary.handle, secondary.handle] });
  const verify = (owned, terminals) => verifyActiveTaskEpisodeContinuity(f.root, [owned], {
    ...f.deps, orca: { ...f.orca, listTerminals: async () => terminals },
  });
  const expected = [{ ownerSessionId: record.ownerSessionId, expectedPreviousEpisodeActiveSessionId: "route", verifiedCurrentEpisodeActiveSessionId: "route" }];
  assert.deepEqual(await verify(record, [primary, shell]), expected);
  assert.deepEqual(await verify(multiHandleRecord, [primary, secondary, shell]), expected);
  await assert.rejects(() => verify(record, [shell]), /Orca terminal evidence no longer matches/);
  for (const invalidSecondary of [
    { ...secondary, handle: "replacement-terminal" },
    { ...secondary, worktreeId: "another-worktree" },
    { ...secondary, connected: false },
    { ...secondary, writable: false },
    { ...secondary, visible: false },
  ]) {
    await assert.rejects(() => verify(multiHandleRecord, [primary, invalidSecondary, shell]), /Orca terminal evidence no longer matches/);
  }
});

// The native client is disposable. It models the documented busy queue boundary;
// no live daemon/session is contacted. The real task caller and publisher run.
for (const provider of ["backlog", "beads"]) {
  for (const failure of [null, "first-refused", "first-uncertain", "callback", "second-refused", "second-uncertain"]) {
    test(`task handoff busy race via real ${provider} caller/publisher: ${failure ?? "admitted"}`, async () => {
      const f = harness({ list: (_count, session) => [session] });
      const taskId = provider === "beads" ? BEADS_TASK_ID : "PRIMECLAW-10.38";
      const initial = provider === "beads" ? activeBeadsTaskRecord(f) : activeTaskRecord(f, {
        provider: "backlog", providerRevision: "c".repeat(40),
        taskEvidence: { task: { id: taskId, path: "backlog/tasks/primeclaw-10.38.md", status: "In Progress" } },
      });
      f.ownership.write(f.root, initial);
      const events = [], requests = [];
      const currentRevision = provider === "beads" ? "d".repeat(32) : "d".repeat(40);
      let callbacks = 0, observedIdle = false;
      const originalWrite = f.ownership.write;
      f.ownership.write = (repo, record) => {
        callbacks += 1; events.push("evidence");
        if (failure === "callback") throw new Error("fixture callback failed");
        originalWrite(repo, record);
      };
      const publisher = new PrimeSessionPublisher({
        async request(request) {
          assert.equal(request.type, "prompt");
          assert.equal(request.activeSessionId, "route");
          assert.equal(observedIdle, true);
          requests.push(request);
          const stage = requests.length === 1 ? "first" : "second";
          events.push(stage);
          // A scheduled heartbeat won the gap AFTER the idle observation.
          // Idle observation is not a reservation; native busy admission needs both options.
          assert.equal(request.queueIfBusy, true);
          assert.equal(request.streamingBehavior, "followUp");
          assert.equal(request.expandPromptTemplates, false);
          assert.equal(request.source, "extension");
          if (failure === `${stage}-refused`) return { success: false, error: `${stage} refused` };
          if (failure === `${stage}-uncertain`) return {
            success: false, error: `${stage} reply lost`, errorInfo: { code: "command_result_uncertain" },
          };
          return { success: true, data: {} };
        }, close() {},
      });
      publisher.list = f.publisher.list;
      publisher.getState = async () => { observedIdle = true; return f.publisher.getState(); };
      const advanced = parseEpisodeOwnership({ ...initial, head: f.git.head(f.worktree), providerRevision: currentRevision, updatedAt: "2026-11-16T03:00:00Z" });
      const deps = { ...f.deps, publisher,
        taskResolver: boundTaskResolver(f),
        taskRunner: noBufferedBacklogRunner(),
        verifyBacklogEvidence: mockVerifyBacklogEvidence,
        prepareEpisodeTaskHistory: () => mockedBacklogPreparation(f, currentRevision),
        advanceBeadsEvidence: () => ({
          record: advanced, previousProviderRevision: initial.providerRevision,
          currentProviderRevision: currentRevision, previousTaskEvidence: initial.taskEvidence,
          currentTaskEvidence: initial.taskEvidence,
          commit() { f.ownership.write(f.root, advanced); return advanced; },
        }),
      };
      const run = () => handoffTaskEpisode(taskId, "accepted focus", f.ctx, deps);
      if (failure) await assert.rejects(run(), failure.includes("uncertain") ? EpisodeStateUncertainError : /refused|callback.*failed/);
      else assert.equal((await run()).admitted, true);
      const firstFailed = failure?.startsWith("first-");
      assert.deepEqual(events, firstFailed ? ["first"] : failure === "callback" ? ["first", "evidence"] : ["first", "evidence", "second"]);
      assert.equal(callbacks, firstFailed ? 0 : 1);
      assert.equal(requests.length, firstFailed || failure === "callback" ? 1 : 2);
      assert.equal(f.nativeEntries.length, 1, "identity-only preflight does not capture; actual handoff captures once");
      const reference = handoffReferenceFromPrompt(requests[0].message);
      const observation = readHandoffObservation(f, reference, requests.map((request) => request.message));
      assert.deepEqual(observation.providerTaskObservation.previousTaskEvidence,
        provider === "backlog" ? mockedBacklogEvidence(initial.providerRevision) : initial.taskEvidence);
      assert.deepEqual(observation.providerTaskObservation.currentTaskEvidence,
        provider === "backlog" ? mockedBacklogEvidence(currentRevision) : initial.taskEvidence);
      assert.equal(f.record.providerRevision, firstFailed || failure === "callback" ? initial.providerRevision : currentRevision);
      assert.match(requests[0].message, /HANDOFF POLICY/);
      if (requests[1]) assert.match(requests[1].message, /EXECUTE POLICY/);
      for (const key of ["ownerSessionId", "taskId", "operationId", "episodeId", "episodeSessionFile", "worktree", "branch"]) {
        assert.deepEqual(f.record[key], initial[key], key);
      }
    });
  }
}

test("retained version-1 real caller/publisher remains idle-only", async () => {
  const f = harness();
  await createRetained(f);
  const requests = [];
  const publisher = new PrimeSessionPublisher({ async request(request) {
    requests.push(request);
    return { success: false, error: "heartbeat made retained Episode busy" };
  }, close() {} });
  publisher.list = f.publisher.list;
  publisher.getState = f.publisher.getState;
  await assert.rejects(handoffSpecEpisode(LOCATION, "accepted focus", f.ctx, { ...f.deps, publisher }), /heartbeat made retained Episode busy/);
  assert.equal(requests.length, 1);
  assert.equal(f.nativeEntries.length, 0, "retained version 1 does not capture task-native observations");
  assert.doesNotMatch(requests[0].message, /<task-handoff-observation-reference>/);
  assert.equal(requests[0].queueIfBusy, false);
  assert.equal(Object.hasOwn(requests[0], "streamingBehavior"), false);
});


// This is a test-owned Unix socket, not a daemon probe. Exercise real JSONL
// framing/correlation/ACK writes through the normal registered tool wrapper.
async function fakeHandoffDaemon(t, onCommand, onGreeting = (socket) => {
  socket.write(`${JSON.stringify({ type: "daemon_hello", protocol: { name: "prime-agent.daemon", version: 7 } })}\n`);
}) {
  const socketRoot = mkdtempSync(join(tmpdir(), "pc-wire-"));
  const socketPath = join(socketRoot, "daemon.sock");
  const frames = [], sockets = new Set(), timers = new Set(), waiters = [];
  let connections = 0;
  const later = (callback, milliseconds) => {
    const timer = setTimeout(() => { timers.delete(timer); callback(); }, milliseconds);
    timers.add(timer);
  };
  const reply = (socket, frame, result = {}, fragmented = false) => {
    const line = `${JSON.stringify({ type: "command_result", id: frame.id, success: true, data: {}, ...result })}\n`;
    if (!fragmented) { socket.write(line); return; }
    // The newline and remainder arrive later, not in the first partial frame.
    socket.write(line.slice(0, 11));
    later(() => socket.write(line.slice(11)), 10);
  };
  const server = createServer((socket) => {
    connections += 1; sockets.add(socket); socket.setEncoding("utf8");
    socket.on("error", () => {}); // A client timeout/close is deliberate in these tests.
    socket.on("close", () => sockets.delete(socket));
    onGreeting(socket, { later });
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
        const frame = JSON.parse(line);
        frames.push({ frame, receivedAt: Date.now() });
        // ACK writes are observed, but the fixture sends no ack_result receipt.
        if (frame.command.type !== "ack_result") onCommand(socket, frame, { reply, later });
        for (const waiter of [...waiters]) if (waiter.predicate(frames)) {
          waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve();
        }
      }
    });
  });
  t.after(async () => {
    for (const timer of timers) clearTimeout(timer);
    for (const socket of sockets) socket.destroy();
    await new Promise((done) => server.close(done));
    rmSync(socketRoot, { recursive: true, force: true });
  });
  await new Promise((done, fail) => { server.once("error", fail); server.listen(socketPath, done); });
  return {
    socketPath, frames, reply,
    get connections() { return connections; },
    seen(predicate) {
      if (predicate(frames)) return Promise.resolve();
      return new Promise((resolve) => waiters.push({ predicate, resolve }));
    },
  };
}

const HANDOFF_WIRE_SENTINELS = {
  prompt: "SYNTHETIC_PRIVATE_HANDOFF_FOCUS_BODY",
  task: "SYNTHETIC_PRIVATE_TASK_HISTORY_BODY",
  credential: "SYNTHETIC_NOT_A_REAL_CREDENTIAL_BODY",
  exception: "SYNTHETIC_RAW_CALLBACK_EXCEPTION_BODY",
};
function assertPrivateSafeHandoffOutput(value) {
  const text = JSON.stringify(value);
  for (const sentinel of Object.values(HANDOFF_WIRE_SENTINELS)) assert.equal(text.includes(sentinel), false, sentinel);
}
function assertWireTransport(observation, received, expected, invocationStarted, returnedAt) {
  const { frame, receivedAt } = received;
  assert.equal(observation.clientId, frame.clientId, "retain the original on-wire client ID");
  assert.equal(observation.commandId, frame.id, "retain the original on-wire command ID");
  assert.equal(frame.command.id, frame.id);
  assert.match(frame.clientId, /^spec-episode:.+/);
  assert.match(frame.id, /^spec_episode_.+/);
  assert.deepEqual(frame.protocol, { name: "prime-agent.daemon", version: 7 });
  assert.equal(frame.type, "command");
  assert.equal(observation.commandType, frame.command.type);
  assert.equal(observation.activeSessionId, frame.command.activeSessionId);
  assert.equal(observation.writeAttempted, true);
  assert.equal(observation.resultReceived, expected.cause === "result");
  assert.equal(observation.cause, expected.cause);
  assert.equal(observation.timeoutMs, 150);
  assert.equal(new Date(observation.startedAt).toISOString(), observation.startedAt);
  const started = Date.parse(observation.startedAt);
  assert.ok(started >= invocationStarted && started <= receivedAt);
  assert.ok(Number.isFinite(observation.elapsedMs) && observation.elapsedMs >= 0);
  assert.ok(observation.elapsedMs <= returnedAt - invocationStarted + 50);
  if (expected.cause === "timeout") assert.ok(observation.elapsedMs >= observation.timeoutMs - 10);
  if (expected.delay) assert.ok(observation.elapsedMs >= expected.delay - 5);
  if (expected.cause === "result") {
    assert.equal(observation.nativeSuccess, expected.success);
    if (expected.ack === false) assert.equal(Object.hasOwn(observation, "ack"), false);
    else {
      assert.match(observation.ack.commandId, /^spec_episode_ack_/);
      assert.equal(observation.ack.writeAttempted, true);
      assert.equal(observation.ack.writeReturned, true);
    }
  } else {
    assert.equal(Object.hasOwn(observation, "nativeSuccess"), false);
    assert.equal(Object.hasOwn(observation, "ack"), false);
  }
  if (expected.code) assert.equal(observation.nativeCode, expected.code);
  else assert.equal(Object.hasOwn(observation, "nativeCode"), false);
  assertPrivateSafeHandoffOutput(observation);
}

// Exercise the execute-only path with the real JSONL client, never a live daemon.
for (const scenario of [
  { name: "admitted bounded facts", outcome: "admitted", cause: "result", success: true },
  { name: "native refusal", outcome: "refused", cause: "result", success: false, code: "busy" },
  { name: "native uncertainty", outcome: "uncertain", cause: "result", success: false, code: "command_result_uncertain" },
  { name: "timeout ignores late result without resend", outcome: "uncertain", cause: "timeout" },
]) {
  test(`execute-only publisher ${scenario.name}`, { timeout: 5000 }, async (t) => {
    let pendingLate;
    const wire = await fakeHandoffDaemon(t, (socket, frame, { reply }) => {
      const command = frame.command;
      if (command.type === "get_state") { reply(socket, frame, { data: { activeSessionId: "route" } }); return; }
      assert.equal(command.type, "prompt", "only one native execute prompt is sent");
      assert.equal(command.activeSessionId, "route");
      assert.equal(command.message, HANDOFF_WIRE_SENTINELS.prompt);
      assert.equal(command.streamingBehavior, "followUp");
      assert.equal(command.queueIfBusy, true);
      assert.equal(command.expandPromptTemplates, false);
      assert.equal(command.source, "extension");
      if (scenario.cause === "timeout") { pendingLate = { socket, frame }; return; }
      reply(socket, frame, {
        success: scenario.success,
        data: { privateTask: HANDOFF_WIRE_SENTINELS.task },
        error: HANDOFF_WIRE_SENTINELS.credential,
        errorInfo: { ...(scenario.code ? { code: scenario.code } : {}), message: HANDOFF_WIRE_SENTINELS.exception },
      }, scenario.success);
    });
    const publisher = new PrimeSessionPublisher(new DaemonJsonlClient(wire.socketPath, { requestTimeoutMs: 150 }));
    t.after(() => publisher.close());
    const invocationStarted = Date.now();
    let delivery, failure;
    try { delivery = await publisher.deliverExecute("route", HANDOFF_WIRE_SENTINELS.prompt); }
    catch (error) { failure = error; delivery = error.delivery; }
    const returnedAt = Date.now();
    assert.ok(delivery, "execute-only delivery returns or attaches factual observation");
    assert.deepEqual(Object.keys(delivery).sort(), ["activeSessionId", "execute"]);
    assert.equal(delivery.activeSessionId, "route");
    assert.equal(delivery.execute.outcome, scenario.outcome);
    if (scenario.outcome === "admitted") assert.equal(failure, undefined);
    else {
      assert.ok(failure instanceof Error);
      assert.equal(failure instanceof EpisodeStateUncertainError, scenario.outcome === "uncertain");
      assert.match(failure.message, new RegExp(`Execute delivery ${scenario.outcome}`));
      assertPrivateSafeHandoffOutput({ message: failure.message, delivery });
    }
    assertPrivateSafeHandoffOutput(delivery);
    assert.ok(JSON.stringify(delivery).length < 2000, "bounded facts exclude raw response/error/prompt bodies");
    const prompts = wire.frames.filter(({ frame }) => frame.command.type === "prompt");
    assert.equal(prompts.length, 1);
    assertWireTransport(delivery.execute.transport, prompts[0], scenario, invocationStarted, returnedAt);
    const snapshot = structuredClone(delivery);
    if (pendingLate) {
      wire.reply(pendingLate.socket, pendingLate.frame);
      // A later same-socket reply is a read barrier, not a retry of execute.
      await publisher.getState("route");
      assert.deepEqual(delivery, snapshot, "late result cannot change the returned uncertainty");
    } else {
      await wire.seen((frames) => frames.some(({ frame }) => frame.command.type === "ack_result"));
    }
    const acknowledgements = wire.frames.filter(({ frame }) => frame.command.type === "ack_result");
    assert.equal(acknowledgements.length, scenario.cause === "timeout" ? 0 : 1);
    if (acknowledgements.length) {
      assert.equal(acknowledgements[0].frame.command.commandId, prompts[0].frame.id);
      assert.equal(acknowledgements[0].frame.id, delivery.execute.transport.ack.commandId);
    }
    assert.equal(wire.frames.filter(({ frame }) => frame.command.type === "prompt").length, 1,
      "no handoff, retry, resend, or late-result continuation");
    assert.equal(wire.connections, 1, "the original request uses one client connection");
  });
}

for (const scenario of [
  "fragmented-success", "delayed-first-success", "lost-first", "late-first", "closed-first",
  "callback-throw", "followUp-refused", "followUp-lost", "preparation-refused",
]) {
  test(`task handoff real JSONL transport/tool diagnostics: ${scenario}`, { timeout: 5000 }, async (t) => {
    const f = harness();
    t.after(() => rmSync(f.root, { recursive: true, force: true }));
    const taskId = "PRIMECLAW-10.38";
    const evidence = { task: { id: taskId, path: "backlog/tasks/primeclaw-10.38.md", status: "In Progress",
      description: HANDOFF_WIRE_SENTINELS.task, comments: [{ body: HANDOFF_WIRE_SENTINELS.credential }] } };
    const initial = activeTaskRecord(f, { provider: "backlog", providerRevision: "c".repeat(40), taskEvidence: evidence });
    f.ownership.write(f.root, initial);
    const events = [];
    let callbacks = 0, pendingLate;
    const originalWrite = f.ownership.write;
    f.ownership.write = (repo, record) => {
      callbacks += 1; events.push("callback");
      if (scenario === "callback-throw") throw new Error(HANDOFF_WIRE_SENTINELS.exception);
      originalWrite(repo, record);
    };
    const summary = transitionSession(f);
    const state = { ...summary, isBashRunning: false, isRunningTools: false,
      hasRunningRlmChildren: false, unfinishedActionCount: 0,
      sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null } };
    let prompts = 0;
    const wire = await fakeHandoffDaemon(t, (socket, frame, { reply, later }) => {
      const command = frame.command;
      if (command.type === "list") {
        if (scenario === "preparation-refused") reply(socket, frame, { success: false,
          error: `${HANDOFF_WIRE_SENTINELS.task} ${HANDOFF_WIRE_SENTINELS.credential}`,
          errorInfo: { code: "not_ready", message: HANDOFF_WIRE_SENTINELS.exception } });
        else reply(socket, frame, { data: { sessions: [summary] } });
        return;
      }
      if (command.type === "get_state") { reply(socket, frame, { data: state }); return; }
      assert.equal(command.type, "prompt", "no alternate command or resend path");
      prompts += 1;
      const first = prompts === 1;
      events.push(first ? "first" : "followUp");
      assert.equal(command.activeSessionId, "route");
      assert.equal(command.queueIfBusy, true);
      assert.equal(command.streamingBehavior, "followUp");
      assert.equal(command.expandPromptTemplates, false);
      assert.equal(command.source, "extension");
      if (first && scenario === "lost-first") return;
      if (first && scenario === "late-first") { pendingLate = { socket, frame }; return; }
      if (first && scenario === "closed-first") { socket.end(); return; }
      if (!first && scenario === "followUp-lost") return;
      if (!first && scenario === "followUp-refused") {
        reply(socket, frame, { success: false, error: `${HANDOFF_WIRE_SENTINELS.task} ${HANDOFF_WIRE_SENTINELS.credential}`,
          errorInfo: { code: "busy", message: HANDOFF_WIRE_SENTINELS.exception } });
        return;
      }
      if (first && scenario === "delayed-first-success") { later(() => reply(socket, frame), 35); return; }
      reply(socket, frame, {}, scenario === "fragmented-success");
    });
    const client = new DaemonJsonlClient(wire.socketPath, { requestTimeoutMs: 150 });
    const publisher = new PrimeSessionPublisher(client);
    const realClose = publisher.close.bind(publisher);
    t.after(realClose);
    // Preserve only this test-owned connection long enough to deliver a result
    // AFTER the tool returns. No production lifecycle path is changed.
    if (scenario === "late-first") publisher.close = () => {};
    const deliver = publisher.deliverHandoff.bind(publisher);
    let publisherError;
    publisher.deliverHandoff = async (...args) => {
      try { return await deliver(...args); }
      catch (error) { publisherError = error; throw error; }
    };
    const tools = new Map();
    createReviewedPlanExtension({ ...f.deps, publisher,
      conversationAfterHandoff: async () => ({ outcome: "skipped", reason: "disabled" }),
      taskResolver: boundTaskResolver(f),
      taskRunner: noBufferedBacklogRunner(),
      verifyBacklogEvidence: mockVerifyBacklogEvidence,
      prepareEpisodeTaskHistory: () => mockedBacklogPreparation(f, "d".repeat(40)),
    })({ registerCommand() {}, registerTool(tool) { tools.set(tool.name, tool); }, on() {},
      sendUserMessage() {}, async sendMessage() {} });
    const invocationStarted = Date.now();
    const result = await tools.get("handoff_task_episode").execute(
      "socket-handoff", { taskId, guidance: HANDOFF_WIRE_SENTINELS.prompt }, undefined, undefined, f.ctx,
    );
    const returnedAt = Date.now();
    if (scenario === "preparation-refused") {
      assert.equal(result.isError, true);
      assert.equal(Object.hasOwn(result.details, "delivery"), false, "the chain did not start");
      assert.equal(wire.frames.length, 1);
      assert.equal(wire.frames[0].frame.command.type, "list");
      assertWireTransport(result.details.transport, wire.frames[0], { cause: "result", success: false,
        code: "not_ready", ack: false }, invocationStarted, returnedAt);
      assert.ok(result.content[0].text.includes(JSON.stringify(result.details.transport)));
      assertPrivateSafeHandoffOutput(result);
      assert.equal(callbacks, 0);
      assert.deepEqual(events, []);
      assert.equal(f.nativeEntries.length, 0);
      assert.deepEqual(f.record, initial);
      return;
    }
    const success = scenario.endsWith("success");
    assert.equal(result.isError, success ? undefined : true);
    const delivery = result.details.delivery;
    assert.ok(delivery, "normal tool details retain the publisher delivery facts");
    assert.equal(delivery.activeSessionId, "route");
    assert.ok(result.content[0].text.includes(JSON.stringify(delivery)), "normal model-visible tool text includes the same bounded facts");
    assertPrivateSafeHandoffOutput(result);
    assert.ok(JSON.stringify(result).length < 16000, "bounded diagnostic output, not raw task/prompt/error bodies");
    const firstStopped = ["lost-first", "late-first", "closed-first"].includes(scenario);
    assert.deepEqual(events, firstStopped ? ["first"] : scenario === "callback-throw" ? ["first", "callback"] : ["first", "callback", "followUp"]);
    assert.equal(callbacks, firstStopped ? 0 : 1);
    assert.equal(delivery.first.outcome, firstStopped ? "uncertain" : "admitted");
    assert.equal(delivery.callback, firstStopped ? "not_attempted" : scenario === "callback-throw" ? "failed" : "completed");
    assert.equal(delivery.followUp.outcome, firstStopped || scenario === "callback-throw" ? "not_attempted"
      : scenario === "followUp-refused" ? "refused" : scenario === "followUp-lost" ? "uncertain" : "admitted");
    if (!success) {
      assert.deepEqual(publisherError.delivery, delivery, "safe wrapper preserves the actual stopped chain");
      if (firstStopped || scenario === "followUp-lost") assert.ok(publisherError instanceof EpisodeStateUncertainError);
      assertPrivateSafeHandoffOutput({ message: publisherError.message, delivery: publisherError.delivery });
      assert.match(result.details.error, /(?:handoff|callback|follow.up).*(?:uncertain|failed|refused)/i);
    } else {
      assert.equal(result.details.admitted, true);
      assert.equal(result.details.taskId, taskId);
      assert.equal(result.details.episodeId, initial.episodeId);
      assert.equal(result.details.episodeActiveSessionId, initial.episodeActiveSessionId);
    }
    const promptFrames = wire.frames.filter(({ frame }) => frame.command.type === "prompt");
    assert.equal(promptFrames.length, firstStopped || scenario === "callback-throw" ? 1 : 2);
    assert.equal(new Set(promptFrames.map(({ frame }) => frame.id)).size, promptFrames.length);
    assert.equal(new Set(wire.frames.map(({ frame }) => frame.clientId)).size, 1, "one original client ID across all commands");
    assertWireTransport(delivery.first.transport, promptFrames[0], {
      cause: scenario === "closed-first" ? "socket_closed" : firstStopped ? "timeout" : "result",
      success: true, ...(scenario === "delayed-first-success" ? { delay: 35 } : {}),
    }, invocationStarted, returnedAt);
    if (promptFrames[1]) assertWireTransport(delivery.followUp.transport, promptFrames[1], {
      cause: scenario === "followUp-lost" ? "timeout" : "result",
      success: scenario !== "followUp-refused", ...(scenario === "followUp-refused" ? { code: "busy" } : {}),
    }, invocationStarted, returnedAt);
    else assert.equal(Object.hasOwn(delivery.followUp, "transport"), false);
    const returnedSnapshot = structuredClone(delivery);
    if (pendingLate) {
      wire.reply(pendingLate.socket, pendingLate.frame);
      // The get_state response is a same-socket read barrier after the late
      // result. The connection works, but no old continuation may resume.
      await publisher.getState("route");
      assert.deepEqual(delivery, returnedSnapshot);
      assert.deepEqual(events, ["first"]);
    }
    const expectedAcknowledged = promptFrames.filter((_frame, index) => index === 0 ? !firstStopped : scenario !== "followUp-lost");
    if (expectedAcknowledged.length) await wire.seen((frames) => frames.filter(({ frame }) => frame.command.type === "ack_result").length >= expectedAcknowledged.length);
    const acknowledgements = wire.frames.filter(({ frame }) => frame.command.type === "ack_result");
    assert.deepEqual(acknowledgements.map(({ frame }) => frame.command.commandId), expectedAcknowledged.map(({ frame }) => frame.id));
    for (const { frame } of acknowledgements) {
      assert.equal(frame.clientId, delivery.first.transport.clientId);
      assert.equal(frame.command.id, frame.id);
      assert.match(frame.id, /^spec_episode_ack_/);
      const stage = frame.command.commandId === delivery.first.transport.commandId ? delivery.first : delivery.followUp;
      assert.equal(stage.transport.ack.commandId, frame.id, "retain the original ACK command ID, not a regenerated one");
    }
    assert.equal(wire.frames.filter(({ frame }) => frame.command.type === "prompt").length, promptFrames.length, "no extra prompt, direct execute, resend, or late-reply restart");
    assert.equal(wire.connections, 1, "no reconnect or replacement client");
    assert.equal(f.record.providerRevision, firstStopped || scenario === "callback-throw" ? initial.providerRevision : "d".repeat(40));
    for (const key of ["ownerSessionId", "taskId", "operationId", "episodeId", "episodeSessionFile", "worktree", "branch"]) assert.deepEqual(f.record[key], initial[key], key);
    assert.equal(f.nativeEntries.length, 1, "one pre-dispatch native observation, never retried");
    assert.ok(promptFrames[0].frame.command.message.includes(HANDOFF_WIRE_SENTINELS.prompt));
    const reference = handoffReferenceFromPrompt(promptFrames[0].frame.command.message);
    readHandoffObservation(f, reference, promptFrames.map(({ frame }) => frame.command.message));
    if (promptFrames[1]) {
      assert.match(promptFrames[1].frame.command.message, /EXECUTE POLICY/);
      assert.equal(promptFrames[1].frame.command.message.includes(HANDOFF_WIRE_SENTINELS.prompt), false);
    }
  });
}


// Real local socket, default publisher/client, no live daemon or provider.
for (const scenario of ["delayed-valid", "delayed-split", "missing", "partial", "invalid", "null", "early-close"]) {
  test(`default publisher daemon greeting: ${scenario}`, { timeout: 10_000 }, async (t) => {
    const valid = scenario.startsWith("delayed-");
    const timers = [];
    const nativeSetTimeout = globalThis.setTimeout;
    t.mock.method(globalThis, "setTimeout", (callback, milliseconds, ...args) => {
      timers.push(milliseconds);
      // Only negative hello waits are shortened. Positive cases use real time
      // beyond the old 3-second deadline; connect/request defaults stay real.
      return nativeSetTimeout(callback, !valid && milliseconds === 15_000 ? 80 : milliseconds, ...args);
    });
    let helloCompleteAt;
    const wire = await fakeHandoffDaemon(t, (socket, frame, { reply }) => {
      assert.ok(helloCompleteAt !== undefined, "no command before complete valid hello");
      reply(socket, frame, { data: frame.command.type === "list" ? { sessions: [] } : {} });
    }, (socket, { later }) => {
      const hello = `${JSON.stringify({ type: "daemon_hello", protocol: { name: "prime-agent.daemon", version: 7 } })}\n`;
      if (valid) {
        later(() => {
          assert.equal(wire.frames.length, 0, "nothing written during delayed greeting");
          if (scenario === "delayed-split") {
            socket.write(hello.slice(0, -1)); // Valid JSON is not a complete JSONL frame yet.
            later(() => {
              assert.equal(wire.frames.length, 0, "no command before hello newline");
              helloCompleteAt = Date.now(); socket.write("\n");
            }, 60);
          } else { helloCompleteAt = Date.now(); socket.write(hello); }
        }, 3_200);
      } else if (scenario === "partial") socket.write(hello.slice(0, -1));
      else if (scenario === "invalid") later(() => socket.write(`${JSON.stringify({
        type: "daemon_hello", protocol: { name: "wrong-protocol", version: 7 },
      })}\n`), 10);
      else if (scenario === "null") later(() => socket.write("null\n"), 10);
      else if (scenario === "early-close") later(() => socket.end(), 10);
    });
    const previousSocket = process.env.PRIME_AGENT_INTERNAL_DAEMON_SUPERVISOR_SOCKET;
    process.env.PRIME_AGENT_INTERNAL_DAEMON_SUPERVISOR_SOCKET = wire.socketPath;
    t.after(() => {
      if (previousSocket === undefined) delete process.env.PRIME_AGENT_INTERNAL_DAEMON_SUPERVISOR_SOCKET;
      else process.env.PRIME_AGENT_INTERNAL_DAEMON_SUPERVISOR_SOCKET = previousSocket;
    });
    const publisher = new PrimeSessionPublisher(); // The actual default transport.
    t.after(() => publisher.close());
    const started = Date.now();
    if (valid) {
      assert.deepEqual(await publisher.list(), []); // Episode read preflight.
      assert.ok(Date.now() - started >= 3_000);
      const delivered = await publisher.deliverExecute("synthetic-route", "synthetic mutation");
      assert.equal(delivered.execute.outcome, "admitted");
      assert.equal(delivered.execute.transport.timeoutMs, 30_000);
      await publisher.getState("synthetic-route"); // Same-socket read barrier after ACK.
      assert.deepEqual(wire.frames.map(({ frame }) => frame.command.type), ["list", "prompt", "ack_result", "get_state"]);
      assert.equal(wire.frames.filter(({ frame }) => frame.command.type === "prompt").length, 1);
      assert.equal(wire.frames[2].frame.command.commandId, wire.frames[1].frame.id);
      assert.ok(timers.includes(30_000), "unchanged subsequent request budget");
    } else {
      await assert.rejects(publisher.list(), (error) => {
        assert.equal(error.transport.writeAttempted, false);
        assert.equal(error.transport.cause, "connect_error");
        return true;
      });
      assert.equal(wire.frames.length, 0, "no command or replay after rejected greeting");
      assert.equal(timers.includes(30_000), false, "request budget starts only after hello");
    }
    assert.equal(wire.connections, 1, "one connection, no retry");
    assert.ok(timers.includes(3_000), "unchanged socket-connect budget");
    assert.ok(timers.includes(15_000), "default hello deadline is 15 seconds");
  });
}


test("upstream recovery modes never delete a remote indirectly during local branch retirement", async (t) => {
  for (const disposition of ["retain", "verify-absent"]) await t.test(disposition, async (t) => {
    const f = cleanupTransportFixture(t);
    // An actual receive hook blocks ordinary deletion in this disposable remote.
    const hook = join(f.upstream.remotePath, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    await assert.rejects(f.adapter().removeBranch(f.record), /Git upstream removal failed/);
    assert.equal(f.localPresent(), true); assert.equal(f.remoteHead(), f.head);
    const pushesAfterRefusal = f.calls.filter((args) => args[0] === "push").length;
    if (disposition === "verify-absent") {
      // Models a separate already-authorized removal, not a finalizer fallback.
      execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", "-d", f.upstream.ref, f.head]);
    }
    const adapter = f.adapter();
    await adapter.removeUpstream(f.record, disposition);
    await adapter.removeBranch(f.record, disposition);
    assert.equal(f.localPresent(), false);
    assert.equal(f.remoteHead(), disposition === "retain" ? f.head : undefined);
    assert.equal(f.calls.filter((args) => args[0] === "push").length, pushesAfterRefusal);
    const reads = f.calls.filter((args) => args[0] === "ls-remote");
    assert.ok(reads.length > 0);
    assert.ok(reads.every((args) => args.at(-1) === f.upstream.ref && args.at(-2) === f.upstream.remotePath));
    assert.equal(f.remoteHead(f.upstream.remote, "refs/heads/unrelated-main"), f.otherHead);
  });
});

test("upstream retention works upfront with no deletion attempt", async (t) => {
  const f = cleanupTransportFixture(t);
  await f.adapter().removeBranch(f.record, "retain");
  assert.equal(f.localPresent(), false); assert.equal(f.remoteHead(), f.head);
  assert.equal(f.calls.some((args) => args[0] === "push"), false);
});

test("upstream recovery refuses absent retention, present separate-removal, drift, and unavailable or malformed exact lookup", async (t) => {
  for (const scenario of ["retain-absent", "verify-present", "drift", "unavailable", "malformed", "ambiguous"]) {
    for (const disposition of scenario === "retain-absent" ? ["retain"] : scenario === "verify-present" ? ["verify-absent"] : ["retain", "verify-absent"]) {
      await t.test(`${scenario}: ${disposition}`, async (t) => {
        const f = cleanupTransportFixture(t);
        if (scenario === "retain-absent") execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", "-d", f.upstream.ref]);
        if (scenario === "drift") execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", f.upstream.ref, f.otherHead]);
        f.beforeCommand = (args) => {
          if (args[0] !== "ls-remote") return;
          if (scenario === "unavailable") return { status: 1, stdout: "", stderr: "remote unavailable" };
          if (scenario === "malformed") return { status: 0, stdout: `not-a-head\t${f.upstream.ref}\n`, stderr: "" };
          if (scenario === "ambiguous") return { status: 0, stdout: `${f.head}\t${f.upstream.ref}\n${f.head}\trefs/heads/foreign\n`, stderr: "" };
        };
        await assert.rejects(f.adapter().removeBranch(f.record, disposition), /upstream|retained|head/);
        assert.equal(f.localPresent(), true);
        assert.equal(f.calls.some((args) => args[0] === "push" || (args[0] === "update-ref" && args.includes("-d"))), false);
      });
    }
  }
});

test("merged finalization verifies and reports separate branch dispositions through nonforced Orca removal", async (t) => {
  for (const disposition of ["retain", "verify-absent"]) for (const removeLocalBranch of [false, true]) {
    await t.test(`${disposition}, provider removes local branch: ${removeLocalBranch}`, async (t) => {
      const f = productionOrcaCleanupFixture(t, "success", removeLocalBranch, disposition);
      if (disposition === "verify-absent") execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", "-d", f.upstream.ref]);
      const gitCalls = [], run = f.runner.run.bind(f.runner);
      f.runner.run = (command, args, options) => { if (command === "git") gitCalls.push(args); return run(command, args, options); };
      const h = orcaCleanupFinalization(f, disposition), result = await h.finalize();
      assert.equal(result.verified, true); assert.equal(result.ownershipRemoved, true);
      assert.equal(result.resourcesRemoved, disposition !== "retain");
      assert.deepEqual(result.branchDispositions, { local: "absent", upstream: disposition === "retain" ? "retained" : "absent" });
      assert.deepEqual(result.providerTaskObservation.resources, await f.adapter.inspect(f.record));
      assert.equal(gitCalls.some((args) => args[0] === "push"), false);
      assert.deepEqual(h.owners(), { "foreign-owner": h.foreign });
      const removal = f.calls.find((args) => args[0] === "worktree" && args[1] === "rm");
      assert.deepEqual(removal, ["worktree", "rm", "--worktree", "id:wt", "--json"]);
      assert.equal(existsSync(f.worktree), false);
    });
  }
});

test("explicit recovery refuses the wrong upstream state before any task clone or runtime removal", async (t) => {
  for (const disposition of ["retain", "verify-absent"]) await t.test(disposition, async () => {
    const h = cleanupHarness("merged", { upstream: disposition !== "retain" });
    h.deps.upstreamDisposition = disposition;
    const before = structuredClone(h.record);
    await assert.rejects(finalizeTaskEpisodeCleanup(before.taskId, h.episodeHead, "merged", h.f.ctx, h.deps), /retained upstream|verified separate upstream removal/);
    assert.equal(h.calls.some(([kind]) => kind.startsWith("remove-")), false);
    assert.deepEqual(h.record, before);
  });
});

test("upstream recovery does not extend abandonment or failed-allocation policy", async (t) => {
  for (const disposition of ["retain", "verify-absent", "invalid"]) for (const outcome of ["merged", "abandoned"]) {
    await t.test(`${outcome}, ${disposition}`, async () => {
      const h = cleanupHarness(outcome, { record: outcome === "merged" ? {
        status: "uncertain", episodeId: undefined, episodeSessionFile: undefined, episodeActiveSessionId: undefined,
      } : {} });
      h.deps.upstreamDisposition = disposition;
      await assert.rejects(finalizeTaskEpisodeCleanup(h.record.taskId, h.episodeHead, outcome, h.f.ctx, h.deps), /upstream|resource identity/);
      assert.equal(h.calls.some(([kind]) => kind.startsWith("remove-")), false);
    });
  }
});

test("registered cleanup schema passes the explicit upstream disposition and does not claim all resources removed", async () => {
  const h = cleanupHarness(), tools = new Map(), guideRoot = join(h.f.root, "guide");
  mkdirSync(join(guideRoot, "skills", "prime-claw-oversee-episode"), { recursive: true });
  writeFileSync(join(guideRoot, "skills", "prime-claw-oversee-episode", "SKILL.md"), "editable owner guidance");
  const seen = [];
  createReviewedPlanExtension({ guideRoot, taskCleanup: h.cleanup, taskCleanupGit: h.cleanupGit,
    taskActions: { async cleanup(taskId, head, outcome, ctx, deps) {
      seen.push(deps.upstreamDisposition);
      return { verified: true, resourcesRemoved: false, ownershipRemoved: true,
        branchDispositions: { local: "absent", upstream: "retained" } };
    } },
  })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {}, sendMessage() {}, sendUserMessage() { throw new Error("no assignment"); } });
  const tool = tools.get("finalize_task_episode");
  assert.deepEqual(tool.parameters.properties.upstreamDisposition.enum, ["delete", "retain", "verify-absent"]);
  assert.equal(tool.parameters.required.includes("upstreamDisposition"), false);
  for (const disposition of [undefined, "retain", "verify-absent"]) {
    const result = await tool.execute("cleanup", { taskId: h.record.taskId, episodeHead: h.episodeHead, outcome: "merged", upstreamDisposition: disposition }, undefined, undefined, h.f.ctx);
    assert.equal(result.isError, undefined); assert.equal(result.details.result.resourcesRemoved, false);
    assert.match(result.content[0].text, /requested cleanup verified/);
    assert.doesNotMatch(result.content[0].text, /resources removed and ownership closed/);
  }
  assert.deepEqual(seen, [undefined, "retain", "verify-absent"]);
});


// Exercise the finalizer with real disposable Git refs/worktrees and the
// production adapter; Orca and daemon commands remain local fixtures.
function trackCleanupLoss(f, h) {
  const effects = [];
  for (const method of ["kill", "deleteSaved"]) {
    const original = f.sessions[method].bind(f.sessions);
    f.sessions[method] = async (...args) => { effects.push(method); return original(...args); };
  }
  const run = f.runner.run.bind(f.runner);
  f.runner.run = (command, args, options) => {
    if (command === "git" && args[0] === "push") effects.push("push");
    return run(command, args, options);
  };
  // Bind the existing independent-history seam without creating a second store.
  f.record.provider = "backlog";
  f.record.providerRevision = "e".repeat(40);
  f.record.taskEvidence = { task: { id: f.record.taskId, path: f.record.taskPath, status: "In Progress" } };
  writeEpisodeOwnership(f.root, f.record);
  h.deps.observeTaskHistory = () => ({ status: "ready", storeDir: join(f.root, "backlog"), head: "f".repeat(40) });
  let present = true;
  h.deps.inspectTaskHistory = () => ({ status: "ready", storeDir: join(f.worktree, "backlog"), present });
  h.deps.cleanupTaskHistory = () => { effects.push("task-clone"); present = false; return { status: "cleaned", storeDir: join(f.worktree, "backlog") }; };
  return { effects, historyPresent: () => present };
}

test("known removability blockers preserve task history, runtime and refs before upstream action", async (t) => {
  for (const scenario of ["lock", "dirt", "ignored-submodule-dirt", "foreign-terminal", "attachment", "busy-descendant", "queue", "scheduler", "identity", "ref-drift"]) {
    await t.test(scenario, async (t) => {
      const f = productionOrcaCleanupFixture(t, "success", false, "delete", scenario === "ignored-submodule-dirt");
      const h = orcaCleanupFinalization(f), loss = trackCleanupLoss(f, h);
      if (scenario === "lock") execFileSync("git", ["-C", f.root, "worktree", "lock", "--reason", "fixture", f.worktree]);
      if (scenario === "dirt") writeFileSync(join(f.worktree, "untracked.txt"), "preserve\n");
      if (scenario === "ignored-submodule-dirt") {
        execFileSync("git", ["-C", f.worktree, "config", "submodule.fixture-module.ignore", "all"]);
        writeFileSync(join(f.worktree, "fixture-module", "data.txt"), "dirty\n");
      }
      if (["attachment", "queue", "scheduler"].includes(scenario)) {
        const state = f.sessions.getState.bind(f.sessions);
        f.sessions.getState = async (...args) => ({ ...await state(...args),
          ...(scenario === "attachment" ? { directAttachedClients: 1 } : {}),
          ...(scenario === "queue" ? { sessionActions: { queuedCount: 1, steering: [], followUps: ["pending"] } } : {}),
          ...(scenario === "scheduler" ? { hasRegisteredCronJob: true } : {}) });
      }
      if (scenario === "busy-descendant") {
        const file = join(f.root, "child.jsonl"); writeFileSync(file, "{}\n");
        const list = f.sessions.list.bind(f.sessions);
        f.sessions.list = async () => [...await list(), { sessionId: "child", sessionFile: file,
          parentSessionId: f.record.episodeId, isSessionActive: true, sessionActions: { queuedCount: 0, steering: [], followUps: [] } }];
      }
      if (["foreign-terminal", "identity"].includes(scenario)) {
        const run = f.runner.run.bind(f.runner);
        f.runner.run = (command, args, options) => {
          const result = run(command, args, options);
          if (command === "orca" && ((scenario === "foreign-terminal" && args[0] === "terminal")
            || (scenario === "identity" && args[0] === "worktree" && args[1] === "show"))) {
            const body = JSON.parse(result.stdout);
            if (scenario === "foreign-terminal") body.result.terminals.push({ handle: "foreign", worktreeId: "wt" });
            else body.result.worktree.identity.key = "foreign";
            return { ...result, stdout: JSON.stringify(body) };
          }
          return result;
        };
      }
      if (scenario === "ref-drift") execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", f.upstream.ref, f.record.baseRef]);
      const owners = h.owners();
      await assert.rejects(h.finalize(), /locked|dirty|idle runtime|foreign|changed|populated submodules/);
      assert.deepEqual(h.owners(), owners);
      assert.deepEqual(loss.effects, []);
      assert.equal(loss.historyPresent(), true);
      assert.ok(existsSync(f.record.episodeSessionFile));
      assert.ok(existsSync(f.worktree));
      assert.equal(f.calls.some((args) => args[1] === "rm"), false);
    });
  }
});

test("upstream policy refusal precedes task clone and runtime loss; both explicit recoveries use the same binding", async (t) => {
  for (const disposition of ["retain", "verify-absent"]) await t.test(disposition, async (t) => {
    const f = productionOrcaCleanupFixture(t, "success", false, disposition);
    const h = orcaCleanupFinalization(f), loss = trackCleanupLoss(f, h), owners = h.owners();
    const hook = join(f.root, ".git", "hooks", "pre-push");
    writeFileSync(hook, "#!/bin/sh\necho fixture-policy-refuses-deletion >&2\nexit 1\n", { mode: 0o755 });
    await assert.rejects(h.finalize(), (error) => {
      assert.match(error.message, /fixture-policy-refuses-deletion/);
      const o = error.providerTaskObservation;
      assert.equal(o.cleanupFailure.stage, "upstream-removal");
      assert.ok(o.resources.runtime); assert.ok(o.resources.upstream);
      assert.equal(o.cleanupFailure.taskHistory.present, true);
      return true;
    });
    assert.deepEqual(h.owners(), owners);
    assert.deepEqual(loss.effects, ["push"]);
    assert.equal(loss.historyPresent(), true); assert.ok(existsSync(f.record.episodeSessionFile));
    if (disposition === "verify-absent") execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", "-d", f.upstream.ref]);
    h.deps.upstreamDisposition = disposition;
    // A new public invocation constructs a fresh adapter, using native config.
    h.deps.cleanup = new CliTaskEpisodeCleanupAdapter(f.root, f.head, { runner: f.runner, sessions: f.sessions });
    const result = await h.finalize();
    assert.deepEqual(result.branchDispositions, { local: "absent", upstream: disposition === "retain" ? "retained" : "absent" });
    assert.equal(result.resourcesRemoved, disposition !== "retain");
    assert.deepEqual(loss.effects, ["push", "task-clone", "kill", "deleteSaved"]);
    assert.deepEqual(h.owners(), { "foreign-owner": h.foreign });
  });
});

test("late nonforced refusal reports actual loss and a fresh same-binding invocation skips removed runtime and upstream", async (t) => {
  const f = productionOrcaCleanupFixture(t, "success", false);
  const h = orcaCleanupFinalization(f), loss = trackCleanupLoss(f, h), owners = h.owners();
  const run = f.runner.run.bind(f.runner); let refuse = true;
  f.runner.run = (command, args, options) => command === "orca" && args[1] === "rm" && refuse
    ? { status: 1, stdout: JSON.stringify({ ok: false, error: { message: "late native refusal" } }), stderr: "" }
    : run(command, args, options);
  await assert.rejects(h.finalize(), (error) => {
    assert.match(error.message, /late native refusal/);
    const o = error.providerTaskObservation;
    assert.equal(o.cleanupFailure.stage, "worktree-removal");
    assert.equal(o.resources.runtime, undefined); assert.equal(o.resources.upstream, undefined);
    assert.ok(o.resources.worktree); assert.ok(o.resources.branch);
    assert.equal(o.cleanupFailure.taskHistory.present, false);
    return true;
  });
  assert.deepEqual(h.owners(), owners);
  assert.deepEqual(loss.effects, ["push", "task-clone", "kill", "deleteSaved"]);
  assert.equal(existsSync(f.record.episodeSessionFile), false);
  refuse = false;
  h.deps.cleanup = new CliTaskEpisodeCleanupAdapter(f.root, f.head, { runner: f.runner, sessions: f.sessions });
  // The native history helper treats proven absence idempotently as well.
  h.deps.cleanupTaskHistory = () => { assert.equal(loss.historyPresent(), false); return { status: "cleaned", storeDir: join(f.worktree, "backlog") }; };
  const result = await h.finalize();
  assert.equal(result.resourcesRemoved, true);
  assert.deepEqual(loss.effects, ["push", "task-clone", "kill", "deleteSaved"]);
  assert.deepEqual(h.owners(), { "foreign-owner": h.foreign });
});

test("runtime mutation boundary rechecks worktree locks, foreign terminals and ref drift before saved-record loss", async (t) => {
  for (const scenario of ["lock", "foreign-terminal", "ref-drift"]) await t.test(scenario, async (t) => {
    const f = productionOrcaCleanupFixture(t, "success", false);
    await f.adapter.removeUpstream(f.record);
    let mutated = false;
    const list = f.sessions.list.bind(f.sessions), run = f.runner.run.bind(f.runner);
    f.sessions.list = async () => {
      if (!mutated) {
        mutated = true;
        if (scenario === "lock") execFileSync("git", ["-C", f.root, "worktree", "lock", f.worktree]);
        if (scenario === "ref-drift") execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", f.upstream.ref, f.record.baseRef]);
      }
      return list();
    };
    f.runner.run = (command, args, options) => {
      const result = run(command, args, options);
      if (mutated && scenario === "foreign-terminal" && command === "orca" && args[0] === "terminal") {
        const body = JSON.parse(result.stdout); body.result.terminals.push({ handle: "foreign", worktreeId: "wt" });
        return { ...result, stdout: JSON.stringify(body) };
      }
      return result;
    };
    const mutations = [];
    f.sessions.kill = async () => { mutations.push("kill"); };
    f.sessions.deleteSaved = async () => { mutations.push("delete"); };
    await assert.rejects(f.adapter.removeRuntime(f.record), /locked|foreign|changed/);
    assert.deepEqual(mutations, []); assert.ok(existsSync(f.record.episodeSessionFile));
  });
});


test("runtime retirement rejects presence/absence disposition drift before root or descendant deletion", async (t) => {
  for (const disposition of ["retain", "verify-absent"]) for (const boundary of ["after-clone", "descendant", "root"]) {
    await t.test(`${disposition}, ${boundary}`, async (t) => {
      const f = productionOrcaCleanupFixture(t, "success", false, disposition);
      if (disposition === "verify-absent") execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref", "-d", f.upstream.ref]);
      const h = orcaCleanupFinalization(f, disposition), loss = trackCleanupLoss(f, h), owners = h.owners();
      const drift = () => execFileSync("git", ["--git-dir", f.upstream.remotePath, "update-ref",
        ...(disposition === "retain" ? ["-d", f.upstream.ref] : [f.upstream.ref, f.head])]);
      if (boundary === "after-clone") {
        const clean = h.deps.cleanupTaskHistory;
        h.deps.cleanupTaskHistory = (...args) => { const result = clean(...args); drift(); return result; };
      } else {
        // Arm at the runtime entry. Flip the disposition after its first
        // inspection, during session-tree planning, before any deletion.
        const list = f.sessions.list.bind(f.sessions), state = f.sessions.getState.bind(f.sessions);
        let armed = false, inspected = false;
        const runtime = f.adapter.removeRuntime.bind(f.adapter);
        f.adapter.removeRuntime = async (...args) => { armed = true; return runtime(...args); };
        f.sessions.getState = async (...args) => { const result = await state(...args); if (armed) inspected = true; return result; };
        const child = boundary === "descendant" ? { sessionId: "child", sessionFile: join(f.root, "runtime-child.jsonl"),
          parentSessionId: f.record.episodeId, isSessionActive: false, isStreaming: false, isCompacting: false,
          sessionActions: { queuedCount: 0, steering: [], followUps: [] } } : undefined;
        if (child) writeFileSync(child.sessionFile, "{}\n");
        f.sessions.list = async () => {
          if (armed && inspected) { drift(); inspected = false; armed = false; }
          return [...await list(), ...(child ? [child] : [])];
        };
      }
      await assert.rejects(h.finalize(), (error) => {
        assert.match(error.message, /retained upstream|upstream absence/);
        assert.equal(error.providerTaskObservation.cleanupFailure.stage, "runtime-removal");
        assert.ok(error.providerTaskObservation.resources.runtime);
        return true;
      });
      assert.deepEqual(loss.effects, ["task-clone"]);
      assert.ok(existsSync(f.record.episodeSessionFile));
      assert.deepEqual(h.owners(), owners);
    });
  }
});

test("locally registered Git-backed Orca and Git-local submodule blockers refuse before any loss", async (t) => {
  for (const engine of ["orca", "local"]) {
    for (const state of ["clean-checkout", "ignored-dirt", "own-admin-modules"]) {
      await t.test(`${engine}: ${state}`, async (t) => {
        const f = productionOrcaCleanupFixture(t, "success", false, "delete", true);
        f.record.engine = engine;
        const modulePath = join(f.worktree, "fixture-module");
        const admin = execFileSync("git", ["-C", f.worktree, "rev-parse", "--absolute-git-dir"], { encoding: "utf8" }).trim();
        assert.ok(existsSync(join(admin, "modules")), "own linked-worktree store, not primary/shared modules");
        if (state === "ignored-dirt") {
          execFileSync("git", ["-C", f.worktree, "config", "submodule.fixture-module.ignore", "all"]);
          writeFileSync(join(modulePath, "data.txt"), "hidden dirt\n");
        }
        if (state === "own-admin-modules") {
          // Disposable setup only: model a checkout already absent while the
          // worktree's own modules store remains. Cleanup must not remove it.
          rmSync(modulePath, { recursive: true, force: true }); mkdirSync(modulePath);
          assert.equal(existsSync(join(modulePath, ".git")), false);
        }
        assert.equal(execFileSync("git", ["-C", f.worktree, "status", "--porcelain"], { encoding: "utf8" }).trim(), "");
        assert.throws(() => execFileSync("git", ["-C", f.root, "worktree", "remove", "--", f.worktree], { stdio: "pipe" }),
          /submodules|Command failed/, "real native nonforced removal refuses; no success mock bypass");
        const h = orcaCleanupFinalization(f), loss = trackCleanupLoss(f, h), owners = h.owners();
        await assert.rejects(h.finalize(), /populated submodules or own admin modules.*nonforced local Git-backed/);
        assert.deepEqual(loss.effects, []); assert.equal(loss.historyPresent(), true);
        assert.ok(existsSync(f.record.episodeSessionFile)); assert.ok(existsSync(join(admin, "modules")));
        assert.equal(execFileSync("git", ["-C", f.root, "rev-parse", "refs/heads/episode-orca"], { encoding: "utf8" }).trim(), f.head);
        assert.equal(execFileSync("git", ["-C", f.root, "ls-remote", "--refs", "delivery", "refs/heads/episode-orca"], { encoding: "utf8" }).trim(), `${f.head}\trefs/heads/episode-orca`);
        assert.deepEqual(h.owners(), owners);
        assert.equal(f.calls.some((args) => args[1] === "rm" || args[1] === "close"), false);
        if (engine === "local") assert.deepEqual(f.calls, [], "Git-local path must not invoke Orca");
      });
    }
  }
});
