import { projectBacklogCreationIdentity, readBacklogCreationIdentity, type BacklogCreationIdentity } from "./backlog-creation-identity.ts";
import { makeBacklogGitEvidence, observeCommittedBacklogTask, referenceCommittedBacklogTask, type BacklogGitEvidence, type SelectedBacklogRepository } from "./backlog-git-evidence.ts";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  lstatSync,
  readFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createConnection, type Socket } from "node:net";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

import {
  admitWorkflowChain,
  canonicalWorkflowPrompt,
} from "./workflow-chain.ts";
import {
  effectiveTaskEpisodeIntegrationBranch,
  isBacklogTaskEpisodeOwnership,
  isPublishedBacklogTaskEpisodeOwnership,
  isBeadsTaskEpisodeOwnership,
  isLegacyEpisodeOwnership,
  isTaskEpisodeOwnership,
  parseEpisodeOwnership,
  readEpisodeOwnership,
  removeTaskEpisodeOwnership,
  withStreamedEpisodeAdmissionLock,
  writeEpisodeOwnership,
  type BacklogTaskEpisodeOwnershipRecord,
  type BeadsTaskEpisodeOwnershipRecord,
  type EpisodeOwnershipRecord,
  type LegacyBacklogTaskEpisodeOwnershipRecord,
  type LegacyEpisodeOwnershipRecord,
  type PublishedBacklogTaskEpisodeOwnershipRecord,
  type TaskEpisodeOwnershipRecord,
} from "./episode-ownership.ts";
import {
  resolveFutureLocationSyntax,
  validateFutureLocation,
  type BacklogTaskSelection,
} from "./reviewed-plan-support.ts";
import {
  detectTaskProvider,
  mutateAndPublishBeadsTaskStatus,
  prepareBeadsWorkspaceTransport,
  readBeadsNativeTask,
  requireBacklogTaskSelection,
  type BeadsTaskMutationPublication,
  type ProviderTaskResolution,
} from "./task-providers.ts";
import {
  ProcessCommandRunner,
  provisionEpisodeProjectPolicy,
  resolveNearestProjectRoot,
  type CommandRunner,
} from "./project-initialization.ts";
import { activeLegacyPlanFiles, restoreBlockedLegacyPlanFiles } from "./legacy-workflow.ts";
import { retainTaskHandoffObservation, type TaskHandoffObservationReference } from "./task-handoff-observation.ts";
import {
  assertGrandfatheredLegacySpecification,
  assertGrandfatheredLegacySpecificationFile,
} from "./legacy-specification-inventory.ts";
import {
  cleanupEpisodeTaskHistoryStore,
  inspectEpisodeTaskHistoryStore,
  observePrimaryTaskHistory,
  prepareEpisodeTaskHistoryWorkspace,
  publishTaskHistoryMutation,
  publishBacklogCreationHistory,
  editBacklogForCreation,
  resolveSynchronizedProviderTask,
  type EpisodeTaskHistoryMutation,
} from "./task-history-workspace.ts";

import {
  advancePublishedBeadsTaskEpisodeEvidence,
  exactDirectRemoteBranchHead,
  meaningfulTaskImplementationPlan,
  reservePublishedBeadsTaskEpisodeOwnership,
  reservePublishedBacklogTaskEpisodeOwnership,
  reserveStreamedBacklogTaskEpisodeOwnership,
  reserveTaskEpisodeOwnership,
  resolveLegacyTaskOwnershipTransitionTarget,
  transitionLegacyEpisodeOwnershipToTask,
  type LegacyTaskOwnershipTransitionGit,
  type LegacyTaskOwnershipTransitionDependencies,
  type LegacyTaskOwnershipTransitionResult,
  type TaskEpisodeReservationInput,
} from "./task-episode-ownership.ts";

/**
 * Provider-aware resolution narrowed to the file-bound Backlog branches in
 * this module. Beads lifecycle branches read native task evidence directly;
 * a Markdown task path is never treated as universal provider identity.
 */
function defaultEpisodeTaskResolver(runner: CommandRunner) {
  return (cwd: string, exactTaskId: string): BacklogTaskSelection | null =>
    requireBacklogTaskSelection(
      resolveSynchronizedProviderTask(cwd, exactTaskId, runner),
      "this Episode lifecycle path",
    );
}

const PROTOCOL_NAME = "prime-agent.daemon";
const MAX_PROTOCOL_VERSION = 7;
const RESERVED_PLAN_DIRECTORIES = new Set(["future", "archive", "blocked"]);

export class DaemonMutationUncertainError extends Error {
  readonly operation: string;
  constructor(operation: string, message: string) {
    super(`${operation} outcome is uncertain: ${message}`);
    this.operation = operation;
    this.name = "DaemonMutationUncertainError";
  }
}
export class EpisodeStateUncertainError extends Error {
  readonly transport?: DaemonCommandObservation;
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options); this.name = "EpisodeStateUncertainError";
    this.transport = errorTransport(options?.cause);
  }
}
export class HandoffFollowUpRejectedError extends Error {
  constructor(message: string, options?: { cause?: unknown }) { super(message, options); this.name = "HandoffFollowUpRejectedError"; }
}
export class OrcaUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) { super(message, options); this.name = "OrcaUnavailableError"; }
}
export class OrcaMutationUncertainError extends Error {
  readonly operation: string;
  constructor(operation: string, message: string, options?: { cause?: unknown }) {
    super(`${operation} outcome is uncertain: ${message}`, options);
    this.operation = operation;
    this.name = "OrcaMutationUncertainError";
  }
}

function isUncertainMutation(error: unknown): boolean {
  return error instanceof DaemonMutationUncertainError
    || error instanceof EpisodeStateUncertainError
    || error instanceof OrcaMutationUncertainError;
}

export type EpisodeResult = LegacyEpisodeOwnershipRecord & { reused: boolean };
export type TaskEpisodeResult = TaskEpisodeOwnershipRecord & { reused: boolean; sessionObservation?: { session: SessionSummary; state: EpisodeSessionState; messages: unknown[] } };

export interface SessionSummary {
  activeSessionId?: string; id?: string; sessionId?: string; sessionFile?: string;
  sessionName?: string; cwd?: string; lifecycle?: "draft" | "live" | "archived";
  activity?: "working" | "idle"; runtimeKind?: "top-level" | "subagent"; rlmDepth?: number;
  isSessionActive?: boolean; isStreaming?: boolean; isCompacting?: boolean;
  isBashRunning?: boolean; isRunningTools?: boolean; hasRunningRlmChildren?: boolean;
  hasActiveHeartbeat?: boolean; hasRegisteredHeartbeat?: boolean; hasRegisteredCronJob?: boolean;
  attachedClients?: number; directAttachedClients?: number; unfinishedActionCount?: number;
  queuedCount?: number;
  sessionActions?: { queuedCount?: number; steering?: unknown[]; followUps?: unknown[]; active?: unknown };
  parentActiveSessionId?: string; parentSessionId?: string; parentSessionPath?: string;
  rlmChildId?: string; workerState?: "starting" | "ready" | "recovering" | "stopping" | "failed";
  statusLabel?: "queued" | "recovering" | "failed";
}
export interface EpisodeSessionState extends SessionSummary { model?: { provider: string }; }
export interface EpisodeHandoffResult {
  admitted: true; sourceLocation: string; episodeId: string; episodeActiveSessionId: string;
  handoffDelivery: "prompt"; executeDelivery: "followUp";
}
export interface BlockedLegacyRestoreResult {
  restored: true; sourceLocation: string; episodeId: string; worktree: string;
  specification: string; implementation: string;
}
export type TaskEpisodeHandoffResult = {
  admitted: true; taskId: string; episodeId: string; episodeActiveSessionId: string;
  handoffDelivery: "prompt"; executeDelivery: "followUp";
  observationReference?: TaskHandoffObservationReference;
  delivery?: HandoffDeliveryObservation;
};
export interface PublishedSession { activeSessionId: string; sessionId: string; sessionFile: string }

export function episodeResultText(result: EpisodeResult): string {
  return `Episode ${result.reused ? "reused" : "created"}: ${JSON.stringify({
    episodeId: result.episodeId,
    episodeActiveSessionId: result.episodeActiveSessionId,
    engine: result.engine,
    projectSetupId: result.projectSetupId,
    worktreeId: result.worktreeId,
    branch: result.branch,
    worktree: result.worktree,
    status: result.status,
    reused: result.reused,
  })}`;
}

export interface GitAdapter {
  repositoryRoot(cwd: string): string;
  head(repo: string): string;
  branch(worktree: string): string;
  worktrees(repo: string): Array<{ path: string; branch?: string }>;
  createWorktree(repo: string, branch: string, worktree: string, baseRef: string): void;
  assertCleanWorktree(worktree: string): void;
  pathStatus(worktree: string, path: string): string;
  commitPromotion(worktree: string, slug: string): string;
}
export interface FilesystemAdapter {
  exists(path: string): boolean;
  hasActiveLegacyPlanFiles(worktree: string): boolean;
  promoteBundle(worktree: string, slug: string, canonicalFolder: string, expectedDigest: string): void;
}
export interface EpisodeOwnershipStore {
  read(projectRoot: string, ownerSessionId?: string): EpisodeOwnershipRecord | null;
  write(projectRoot: string, record: EpisodeOwnershipRecord): void;
}
export interface SessionPublisher {
  list(): Promise<SessionSummary[]>;
  getState(activeSessionId: string): Promise<EpisodeSessionState>;
  getMessages?(activeSessionId: string): Promise<unknown[]>;
  kill?(activeSessionId: string): Promise<void>;
  deleteSaved?(sessionFile: string): Promise<void>;
  createFresh(options: { worktree: string; sessionName: string; model?: { provider: string; id: string }; onAllocated?: (identity: { sessionId: string; sessionFile: string }) => void | Promise<void> }): Promise<PublishedSession>;
  reopen(options: { sessionFile: string; sessionId: string; worktree: string; model?: { provider: string; id: string } }): Promise<PublishedSession>;
  deliverExecute(activeSessionId: string, prompt: string): Promise<void | ExecuteDeliveryObservation>;
  deliverHandoff(activeSessionId: string, handoffPrompt: string, executePrompt: string, onHandoffAdmitted?: () => void | Promise<void>, queueHandoffIfBusy?: boolean): Promise<void | HandoffDeliveryObservation>;
  close(): void;
}
export interface OrcaProjectSetup {
  id: string; projectId: string; hostId: string; path: string; displayName: string;
  environmentLabel: string; platform?: string; routingEnvironmentId?: string;
}
export interface OrcaWorktree {
  id: string; identity: string; path: string; branch: string; head: string; projectSetupId: string;
}
export interface OrcaTerminal {
  handle: string; connected: boolean; writable: boolean; agentIdentity?: string; worktreeId: string;
  tabId?: string; leafId?: string; worktreePath?: string; visible: boolean;
}
export interface OrcaAdapter {
  listReadySetups(projectRoot: string): Promise<OrcaProjectSetup[]>;
  createWorktree(options: { setup: OrcaProjectSetup; name: string; baseRef: string }): Promise<OrcaWorktree>;
  showWorktree(worktreeId: string, routingEnvironmentId?: string): Promise<OrcaWorktree>;
  launchTaskTerminal(options: { worktreeId: string; model: { provider: string; id: string }; routingEnvironmentId?: string }): Promise<string>;
  createLaunchAutomation(options: { worktreeId: string; name: string; prompt: string; routingEnvironmentId?: string }): Promise<string>;
  runAutomation(id: string, routingEnvironmentId?: string): Promise<string>;
  removeAutomation(id: string, routingEnvironmentId?: string): Promise<void>;
  listTerminals(worktreeId: string, routingEnvironmentId?: string): Promise<OrcaTerminal[]>;
  readTerminalScreen(handle: string, routingEnvironmentId?: string): Promise<{ source: string; text: string }>;
}
export interface EpisodeDependencies {
  git?: GitAdapter;
  filesystem?: FilesystemAdapter;
  ownership?: EpisodeOwnershipStore;
  publisher?: SessionPublisher;
  orca?: OrcaAdapter;
  guideRoot?: string;
  wait?: (ms: number) => Promise<void>;
  bindingAttempts?: number;
}
export interface TaskEpisodeHandoffDependencies extends EpisodeDependencies {
  appendEntry?: (customType: string, data: unknown) => void;
  taskRunner?: CommandRunner;
  taskResolver?: (cwd: string, taskId: string) => BacklogTaskSelection | null;
  prepareEpisodeTaskHistory?: typeof prepareEpisodeTaskHistoryWorkspace;
  verifyBacklogEvidence?: typeof makeBacklogGitEvidence;
  advanceBeadsEvidence?: typeof advancePublishedBeadsTaskEpisodeEvidence;
  now?: () => string;
}
export interface EpisodeOwnershipTransitionDependencies extends EpisodeDependencies {
  transitionGit?: LegacyTaskOwnershipTransitionGit;
  taskRunner?: CommandRunner;
  taskResolver?: (cwd: string, taskId: string) => BacklogTaskSelection | null;
  transitionTargetResolver?: NonNullable<LegacyTaskOwnershipTransitionDependencies["transitionTargetResolver"]>;
  transitionNow?: () => string;
  transitionOwnership?: (...args: Parameters<typeof transitionLegacyEpisodeOwnershipToTask>) =>
    LegacyTaskOwnershipTransitionResult | Promise<LegacyTaskOwnershipTransitionResult>;
}

export interface EpisodeCreationOptions { host?: string }

export interface TaskEpisodeAdmissionGit {
  repositoryRoot(cwd: string): string;
  branch(repo: string): string;
  head(repo: string): string;
  upstreamHead(repo: string): string;
  trackedStatus(repo: string): string;
  operationInProgress(repo: string): boolean;
  commitPaths(repo: string, ref: string): string[];
  pathStatus(repo: string, path: string): string;
  commitOnlyPath(repo: string, path: string, message: string): string;
  push(repo: string): void;
}

export interface TaskEpisodeAdmissionOptions {
  engine: "orca" | "local";
  projectSetupId?: string;
  routingEnvironmentId?: string;
  operationId?: string;
  sessionId?: string;
}

export type TaskEpisodeCreationResult = TaskEpisodeResult & {
  admissionPushError?: string;
  branchLocalStatus?: LocalBacklogStatusCommit & { publishedTaskEvidence?: BacklogGitEvidence };
  /** Native mutation/push results; a successful push is not exact-task publication proof. */
  beadsTaskMutation?: PublishedBeadsTaskMutation;
  currentTask?: ProviderTaskResolution | BacklogTaskSelection | BacklogCreationIdentity;
  /** A post-allocation observation gap, not an assignment or allocation failure. */
  taskObservationFailure?: "project-mismatch" | "native-lookup-failed" | "path-mismatch";
};

export interface TaskEpisodeAllocationDependencies extends EpisodeDependencies {
  admissionRunner?: CommandRunner;
  taskResolver?: (cwd: string, taskId: string) => BacklogTaskSelection | null;
  prepareEpisodeTaskHistory?: (...args: Parameters<typeof prepareEpisodeTaskHistoryWorkspace>) =>
    ReturnType<typeof prepareEpisodeTaskHistoryWorkspace> | Promise<ReturnType<typeof prepareEpisodeTaskHistoryWorkspace>>;
  /** Ephemeral evidence from fresh branch-local status admission. */
  branchLocalAdmissionEvidence?: BacklogGitEvidence;
  beadsTransport?: typeof prepareBeadsWorkspaceTransport;
  beadsTaskReader?: typeof readBeadsNativeTask;
  now?: () => string;
}

export interface TaskEpisodeCreationDependencies extends TaskEpisodeAllocationDependencies {
  admissionGit?: TaskEpisodeAdmissionGit;
  providerDetector?: typeof detectTaskProvider;
  providerTaskResolver?: typeof resolveSynchronizedProviderTask;
  commitTaskStatus?: (options: ConversationTaskStatusOptions & { expectedProvider: "beads" }) => ConversationTaskStatusCommitResult;
  reserveTaskOwnership?: typeof reserveTaskEpisodeOwnership;
  reservePublishedBacklogTaskOwnership?: typeof reservePublishedBacklogTaskEpisodeOwnership;
  reserveBeadsTaskOwnership?: typeof reservePublishedBeadsTaskEpisodeOwnership;
  publishTaskHistory?: typeof publishTaskHistoryMutation;
  allocateTaskEpisode?: typeof allocateReservedTaskEpisode;
  reservationOperationId?: string;
}
export interface TaskEpisodeCleanupGit {
  repositoryRoot(cwd: string): string;
  branch(repo: string): string;
}

export type TaskEpisodeCleanupOutcome = "merged" | "abandoned";
export type TaskEpisodeUpstreamDisposition = "delete" | "retain" | "verify-absent";
export type TaskEpisodeCleanupSnapshot = {
  runtime?: { cwd: string; idle: boolean };
  worktree?: { path: string; branch: string; head: string; clean: boolean };
  branch?: { name: string; head: string };
  upstream?: { remote: string; ref: string; head: string };
};
export interface TaskEpisodeCleanupAdapter {
  inspect(record: TaskEpisodeOwnershipRecord): Promise<TaskEpisodeCleanupSnapshot>;
  removeRuntime(record: TaskEpisodeOwnershipRecord, disposition?: TaskEpisodeUpstreamDisposition): Promise<void>;
  removeUpstream(record: TaskEpisodeOwnershipRecord, disposition?: TaskEpisodeUpstreamDisposition): Promise<void>;
  removeWorktree(record: TaskEpisodeOwnershipRecord, disposition?: TaskEpisodeUpstreamDisposition): Promise<void>;
  removeBranch(record: TaskEpisodeOwnershipRecord, disposition?: TaskEpisodeUpstreamDisposition): Promise<void>;
}
export interface TaskEpisodeCleanupDependencies {
  upstreamDisposition?: TaskEpisodeUpstreamDisposition;
  ownership?: Pick<EpisodeOwnershipStore, "read"> & {
    removeTask(projectRoot: string, expected: TaskEpisodeOwnershipRecord): void;
  };
  cleanupGit?: TaskEpisodeCleanupGit;
  cleanup: TaskEpisodeCleanupAdapter;
  taskRunner?: CommandRunner;
  taskResolver?: (cwd: string, taskId: string) => BacklogTaskSelection | null;
  beadsTransport?: typeof prepareBeadsWorkspaceTransport;
  beadsTaskReader?: typeof readBeadsNativeTask;
  inspectTaskHistory?: typeof inspectEpisodeTaskHistoryStore;
  observeTaskHistory?: typeof observePrimaryTaskHistory;
  cleanupTaskHistory?: typeof cleanupEpisodeTaskHistoryStore;
}
export type TaskEpisodeCleanupResult = {
  verified: true;
  outcome: TaskEpisodeCleanupOutcome;
  taskId: string;
  episodeHead: string;
  resourcesRemoved: boolean;
  ownershipRemoved: true;
  branchDispositions: { local: "absent"; upstream: "retained" | "absent" };
  providerTaskObservation: Record<string, unknown>;
};

function runGitRaw(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
function runGit(cwd: string, args: string[]): string {
  return runGitRaw(cwd, args).trim();
}
function taskIntegrationBranch(
  git: Pick<GitAdapter, "branch">,
  repo: string,
  expected?: string,
): string {
  const branch = git.branch(repo);
  try {
    execFileSync("git", ["check-ref-format", `refs/heads/${branch}`], { stdio: "ignore" });
    if (execFileSync("git", ["check-ref-format", "--branch", branch], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim() !== branch) throw new Error("Branch shorthand is not a literal branch");
  } catch {
    throw new Error("Task Episode requires a valid named integration branch");
  }
  if (expected !== undefined && branch !== expected) {
    throw new Error(`Task Episode owner checkout must stay on recorded integration branch ${expected}; found ${branch}`);
  }
  return branch;
}

export class CliGitAdapter implements GitAdapter {
  private readonly runner: (cwd: string, args: string[]) => string;
  constructor(runner: (cwd: string, args: string[]) => string = runGit) { this.runner = runner; }
  repositoryRoot(cwd: string): string { return realpathSync(this.runner(cwd, ["rev-parse", "--show-toplevel"])); }
  head(repo: string): string { return this.runner(repo, ["rev-parse", "HEAD"]); }
  branch(worktree: string): string { return this.runner(worktree, ["symbolic-ref", "--short", "HEAD"]); }
  worktrees(repo: string): Array<{ path: string; branch?: string; locked?: boolean }> {
    const output = this.runner(repo, ["worktree", "list", "--porcelain"]);
    if (!output) return [];
    return output.split("\n\n").map((block) => {
      const lines = block.split("\n");
      const path = lines.find((line) => line.startsWith("worktree "))?.slice(9) ?? "";
      const branchRef = lines.find((line) => line.startsWith("branch "))?.slice(7);
      return { path: resolve(path), branch: branchRef?.replace(/^refs\/heads\//, ""),
        ...(lines.some((line) => line === "locked" || line.startsWith("locked ")) ? { locked: true } : {}) };
    }).filter((entry) => entry.path !== "");
  }
  createWorktree(repo: string, branch: string, worktree: string, baseRef: string): void {
    this.runner(repo, ["worktree", "add", "-b", branch, worktree, baseRef]);
  }
  assertCleanWorktree(worktree: string): void {
    const status = this.runner(worktree, ["status", "--porcelain"]);
    if (status !== "") throw new Error(`New episode worktree is not clean: ${status}`);
  }
  pathStatus(worktree: string, path: string): string {
    return this.runner(worktree, ["status", "--porcelain", "--untracked-files=all", "--", path]);
  }
  commitPromotion(worktree: string, slug: string): string {
    this.runner(worktree, ["add", "-A"]);
    this.runner(worktree, ["commit", "--allow-empty", "-m", `chore: promote ${slug} specification`]);
    return this.head(worktree);
  }
}
export class CliTaskEpisodeAdmissionGit implements TaskEpisodeAdmissionGit {
  repositoryRoot(cwd: string): string { return realpathSync(runGit(cwd, ["rev-parse", "--show-toplevel"])); }
  branch(repo: string): string { return runGit(repo, ["symbolic-ref", "--short", "HEAD"]); }
  head(repo: string): string { return runGit(repo, ["rev-parse", "HEAD"]); }
  upstreamHead(repo: string): string { return runGit(repo, ["rev-parse", "@{upstream}"]); }
  trackedStatus(repo: string): string { return runGit(repo, ["status", "--porcelain=v1", "--untracked-files=no"]); }
  operationInProgress(repo: string): boolean {
    return ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "sequencer"]
      .some((marker) => existsSync(resolve(repo, runGit(repo, ["rev-parse", "--git-path", marker]))));
  }
  commitPaths(repo: string, ref: string): string[] {
    const output = runGitRaw(repo, ["diff-tree", "--root", "--no-commit-id", "--name-only", "-z", "-r", ref, "--"]);
    return output.split("\0").filter(Boolean);
  }
  pathStatus(repo: string, path: string): string { return runGit(repo, ["status", "--porcelain", "--", path]); }
  commitOnlyPath(repo: string, path: string, message: string): string {
    runGit(repo, ["--literal-pathspecs", "add", "--", path]);
    runGit(repo, ["--literal-pathspecs", "commit", "--only", "-m", message, "--", path]);
    return this.head(repo);
  }
  push(repo: string): void { runGit(repo, ["push"]); }
}

export class CliTaskEpisodeCleanupGit implements TaskEpisodeCleanupGit {
  repositoryRoot(cwd: string): string { return realpathSync(runGit(cwd, ["rev-parse", "--show-toplevel"])); }
  branch(repo: string): string { return runGit(repo, ["symbolic-ref", "--short", "HEAD"]); }
}

export function bundleContentDigest(folder: string, topNames?: string[]): string {
  const hash = createHash("sha256");
  const walk = (absolute: string, relativePath: string): void => {
    const stat = lstatSync(absolute);
    if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) {
      throw new Error(`Approved bundle contains unsupported entry: ${relativePath || "."}`);
    }
    const kind = stat.isDirectory() ? "directory" : "file";
    hash.update(`${kind}\0${Buffer.byteLength(relativePath)}\0${relativePath}\0`);
    if (stat.isFile()) {
      const bytes = readFileSync(absolute);
      hash.update(`${bytes.length}\0`); hash.update(bytes); return;
    }
    const names = relativePath === "" && topNames ? [...topNames].sort() : readdirSync(absolute).sort();
    for (const name of names) walk(join(absolute, name), relativePath ? `${relativePath}/${name}` : name);
  };
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`Approved bundle folder is missing: ${folder}`);
  walk(folder, "");
  return hash.digest("hex");
}

export class NodeFilesystemAdapter implements FilesystemAdapter {
  exists(path: string): boolean { return existsSync(path); }
  hasActiveLegacyPlanFiles(worktree: string): boolean { return activeLegacyPlanFiles(worktree) !== null; }
  promoteBundle(worktree: string, slug: string, canonicalFolder: string, expectedDigest: string): void {
    const plans = join(worktree, ".ralph", "plans");
    const source = join(plans, "future", slug);
    if (bundleContentDigest(canonicalFolder) !== expectedDigest) throw new Error("Approved bundle changed after implementation admission");
    rmSync(source, { recursive: true, force: true });
    mkdirSync(dirname(source), { recursive: true });
    cpSync(canonicalFolder, source, { recursive: true, errorOnExist: true, force: false });
    if (bundleContentDigest(source) !== expectedDigest) throw new Error("Approved bundle copy did not preserve exact content");
    const bundleEntries = readdirSync(source, { withFileTypes: true });
    const reserved = bundleEntries.find((entry) => RESERVED_PLAN_DIRECTORIES.has(entry.name));
    if (reserved) throw new Error(`Approved bundle conflicts with reserved plan lifecycle directory: ${reserved.name}`);
    for (const entry of readdirSync(plans, { withFileTypes: true })) {
      if (RESERVED_PLAN_DIRECTORIES.has(entry.name)) continue;
      rmSync(join(plans, entry.name), { recursive: true, force: true });
    }
    const names = bundleEntries.map((entry) => entry.name);
    for (const entry of bundleEntries) cpSync(join(source, entry.name), join(plans, entry.name), { recursive: true, errorOnExist: true, force: false });
    if (bundleContentDigest(plans, names) !== expectedDigest) throw new Error("Promoted active plan does not match the approved bundle");
    if (bundleContentDigest(canonicalFolder) !== expectedDigest) throw new Error("Approved bundle changed during promotion");
    rmSync(source, { recursive: true, force: false });
    if (!this.hasActiveLegacyPlanFiles(worktree)) {
      throw new Error("Promoted legacy Episode is missing its readable non-empty active specification and implementation plan");
    }
  }
}
const defaultOwnershipStore: EpisodeOwnershipStore = { read: readEpisodeOwnership, write: writeEpisodeOwnership };

/** Ephemeral facts from one original JSONL request, never a receipt or retry key. */
export interface DaemonCommandObservation {
  clientId: string; commandId: string; commandType: string; activeSessionId?: string;
  startedAt: string; elapsedMs: number; timeoutMs: number;
  writeAttempted: boolean; resultReceived: boolean;
  nativeSuccess?: boolean; nativeCode?: string; causeCode?: string;
  cause: "result" | "timeout" | "socket_error" | "socket_closed" | "write_error" | "connect_error";
  /** Local ack_result write only; not confirmation of native acknowledgement. */
  ack?: { commandId: string; writeAttempted: true; writeReturned: boolean };
}
export interface ExecuteDeliveryObservation {
  activeSessionId: string;
  execute: HandoffDeliveryStage;
}
export interface HandoffDeliveryObservation {
  activeSessionId: string;
  first: HandoffDeliveryStage;
  callback: "not_required" | "not_attempted" | "completed" | "failed";
  followUp: HandoffDeliveryStage;
}
export interface HandoffDeliveryStage {
  outcome: "not_attempted" | "admitted" | "refused" | "failed" | "uncertain";
  transport?: DaemonCommandObservation;
}
// Only bounded machine tokens, never native error text, prompt bodies or paths.
function diagnosticToken(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value) ? value : undefined;
}
function errorTransport(error: unknown): DaemonCommandObservation | undefined {
  return error && typeof error === "object" && "transport" in error
    ? error.transport as DaemonCommandObservation | undefined : undefined;
}

interface DaemonResponse {
  id?: string;
  success?: boolean;
  error?: string;
  errorInfo?: { code?: string; clientId?: string; commandId?: string };
  data?: unknown;
  type?: string;
  protocol?: { name?: string; version?: number };
  transport?: DaemonCommandObservation;
}

export class DaemonJsonlClient {
  private socket?: Socket;
  private protocolVersion?: number;
  private lineBuffer = "";
  private helloResolve?: () => void;
  private helloReject?: (error: Error) => void;
  private pending = new Map<string, {
    resolve: (response: DaemonResponse) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    acknowledge: boolean;
    started: number;
    observation: DaemonCommandObservation;
  }>();
  private readonly clientId = `spec-episode:${randomUUID()}`;

  private readonly socketPath: string;
  private readonly options: { requestTimeoutMs?: number };
  constructor(socketPath: string, options: { requestTimeoutMs?: number } = {}) {
    this.socketPath = socketPath;
    this.options = options;
  }

  async connect(timeoutMs = 3000): Promise<void> {
    if (this.socket) return;
    const socket = createConnection(this.socketPath);
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("error", (error) => this.failAll("socket_error", error));
    socket.on("close", () => this.failAll("socket_closed"));

    await new Promise<void>((resolveConnect, rejectConnect) => {
      const timer = setTimeout(() => rejectConnect(new Error("Timed out connecting to Prime Agent daemon")), timeoutMs);
      socket.once("connect", () => { clearTimeout(timer); resolveConnect(); });
      socket.once("error", (error) => { clearTimeout(timer); rejectConnect(error); });
    });
    if (!this.protocolVersion) {
      await new Promise<void>((resolveHello, rejectHello) => {
        const timer = setTimeout(() => rejectHello(new Error("Timed out waiting for Prime Agent daemon handshake")), 15_000);
        this.helloResolve = () => { clearTimeout(timer); resolveHello(); };
        this.helloReject = (error) => { clearTimeout(timer); rejectHello(error); };
        if (this.protocolVersion) this.helloResolve();
      });
    }
  }

  async request(command: Record<string, unknown>, timeoutMs = this.options.requestTimeoutMs ?? 30_000): Promise<DaemonResponse> {
    const started = Date.now();
    const id = `spec_episode_${randomUUID()}`;
    const observation: DaemonCommandObservation = {
      clientId: this.clientId, commandId: id, commandType: diagnosticToken(command.type) ?? "unknown",
      ...(diagnosticToken(command.activeSessionId) ? { activeSessionId: command.activeSessionId as string } : {}),
      startedAt: new Date(started).toISOString(), elapsedMs: 0, timeoutMs,
      writeAttempted: false, resultReceived: false, cause: "connect_error",
    };
    try { await this.connect(); }
    catch (error) {
      observation.elapsedMs = Math.max(0, Date.now() - started);
      const code = error && typeof error === "object" && "code" in error ? diagnosticToken(error.code) : undefined;
      if (code) observation.causeCode = code;
      throw Object.assign(new Error("Prime Agent daemon connection failed before command write"), { transport: observation });
    }
    const wire = {
      type: "command", id,
      protocol: { name: PROTOCOL_NAME, version: this.protocolVersion },
      clientId: this.clientId, command: { ...command, id },
    };
    return new Promise<DaemonResponse>((resolveResponse, rejectResponse) => {
      const acknowledge = ["create", "prompt", "kill", "delete_saved_session"].includes(observation.commandType);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        observation.cause = "timeout";
        observation.elapsedMs = Math.max(0, Date.now() - started);
        rejectResponse(this.requestFailure(observation, acknowledge));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolveResponse, reject: rejectResponse, timer, acknowledge, started, observation });
      try {
        observation.writeAttempted = true;
        this.socket!.write(`${JSON.stringify(wire)}\n`);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        observation.cause = "write_error";
        observation.elapsedMs = Math.max(0, Date.now() - started);
        const code = error && typeof error === "object" && "code" in error ? diagnosticToken(error.code) : undefined;
        if (code) observation.causeCode = code;
        rejectResponse(this.requestFailure(observation, acknowledge));
      }
    });
  }

  close(): void {
    this.socket?.end();
    this.socket?.destroy();
    this.socket = undefined;
  }

  private requestFailure(observation: DaemonCommandObservation, acknowledge: boolean): Error {
    const message = `Prime Agent daemon command stopped: ${observation.cause}`;
    const error = acknowledge
      ? new DaemonMutationUncertainError(observation.commandType, message)
      : new Error(message);
    return Object.assign(error, { transport: observation });
  }

  private onData(chunk: string): void {
    this.lineBuffer += chunk;
    while (true) {
      const newline = this.lineBuffer.indexOf("\n");
      if (newline < 0) break;
      const line = this.lineBuffer.slice(0, newline);
      this.lineBuffer = this.lineBuffer.slice(newline + 1);
      let message: DaemonResponse;
      try { message = JSON.parse(line); } catch { continue; }
      if (message === null || typeof message !== "object") continue;
      if (message.type === "daemon_hello") {
        const version = message.protocol?.version;
        if (message.protocol?.name !== PROTOCOL_NAME || typeof version !== "number" || version < 7) {
          this.helloReject?.(new Error("Unsupported Prime Agent daemon protocol"));
          continue;
        }
        this.protocolVersion = Math.min(version, MAX_PROTOCOL_VERSION);
        this.helloResolve?.();
        this.helloResolve = undefined;
        this.helloReject = undefined;
        continue;
      }
      if (!message.id) continue;
      const pending = this.pending.get(message.id);
      if (!pending) continue; // A late result cannot restart a returned request or chain.
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      const observation = pending.observation;
      observation.elapsedMs = Math.max(0, Date.now() - pending.started);
      observation.resultReceived = true;
      observation.cause = "result";
      if (typeof message.success === "boolean") observation.nativeSuccess = message.success;
      const code = diagnosticToken(message.errorInfo?.code);
      if (code) observation.nativeCode = code;
      if (pending.acknowledge) observation.ack = this.acknowledge(message.id);
      pending.resolve({ ...message, transport: observation });
    }
  }

  private acknowledge(commandId: string): DaemonCommandObservation["ack"] {
    if (!this.socket || !this.protocolVersion) return undefined;
    const id = `spec_episode_ack_${randomUUID()}`;
    const ack = { commandId: id, writeAttempted: true as const, writeReturned: false };
    try {
      this.socket.write(`${JSON.stringify({
        type: "command", id,
        protocol: { name: PROTOCOL_NAME, version: this.protocolVersion },
        clientId: this.clientId, command: { id, type: "ack_result", commandId },
      })}\n`);
      ack.writeReturned = true;
    } catch { /* Local ACK failure does not erase the already-received result. */ }
    return ack;
  }

  private failAll(cause: "socket_error" | "socket_closed", error?: Error): void {
    this.helloReject?.(new Error(`Prime Agent daemon connection stopped: ${cause}`));
    this.helloResolve = undefined;
    this.helloReject = undefined;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      const observation = pending.observation;
      observation.cause = cause;
      observation.elapsedMs = Math.max(0, Date.now() - pending.started);
      const code = error && "code" in error ? diagnosticToken(error.code) : undefined;
      if (code) observation.causeCode = code;
      pending.reject(this.requestFailure(observation, pending.acknowledge));
    }
    this.pending.clear();
  }
}

function daemonSocketPath(): string {
  const socketPath = process.env.PRIME_AGENT_INTERNAL_DAEMON_SUPERVISOR_SOCKET;
  if (!socketPath) {
    throw new Error("Episode creation requires a daemon-backed Prime Agent session");
  }
  return socketPath;
}

function requireSuccess(response: DaemonResponse, operation: string): unknown {
  if (response.success !== true) {
    const error = response.errorInfo?.code === "command_result_uncertain"
      ? new DaemonMutationUncertainError(operation, response.error ?? "daemon reported an uncertain mutation")
      : new Error(`${operation} failed: ${response.error ?? "unknown daemon error"}`);
    // Keep native failure correlation through wrappers without copying raw data.
    throw Object.assign(error, { transport: response.transport });
  }
  return response.data;
}

function daemonLaunchEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !entry[0].startsWith("PRIME_AGENT_INTERNAL_"),
    ),
  );
}


export interface PrimeSessionManagerClass {
  create(cwd: string): { getSessionFile(): string | undefined; getSessionId(): string; flushNow(): void };
}
export function runtimeSessionManagerClass(sessionManager: object): PrimeSessionManagerClass {
  const candidate = Object.getPrototypeOf(sessionManager)?.constructor as Partial<PrimeSessionManagerClass> | undefined;
  if (!candidate || typeof candidate.create !== "function") throw new Error("Prime Agent did not expose a runtime SessionManager with create");
  return candidate as PrimeSessionManagerClass;
}
export class PrimeSessionPublisher implements SessionPublisher {
  private readonly client: DaemonJsonlClient;
  private readonly SessionManager?: PrimeSessionManagerClass;
  constructor(client = new DaemonJsonlClient(daemonSocketPath()), SessionManager?: PrimeSessionManagerClass) {
    this.client = client;
    this.SessionManager = SessionManager;
  }
  async list(): Promise<SessionSummary[]> {
    const data = requireSuccess(await this.client.request({ type: "list", all: true }), "episode session list");
    const sessions = data && typeof data === "object" ? (data as { sessions?: unknown }).sessions : undefined;
    if (!Array.isArray(sessions)) throw new Error("Episode session list returned a malformed sessions payload");
    return sessions as SessionSummary[];
  }
  async getState(activeSessionId: string): Promise<EpisodeSessionState> {
    const data = requireSuccess(await this.client.request({ type: "get_state", activeSessionId }), "episode state check");
    if (!data || typeof data !== "object") throw new Error("Episode state check returned no usable state");
    return data as EpisodeSessionState;
  }
  async getMessages(activeSessionId: string): Promise<unknown[]> {
    const data = requireSuccess(await this.client.request({ type: "get_messages", activeSessionId }), "episode messages");
    const messages = data && typeof data === "object" ? (data as { messages?: unknown }).messages : undefined;
    if (!Array.isArray(messages)) throw new Error("Episode messages returned a malformed messages payload");
    return messages;
  }
  async kill(activeSessionId: string): Promise<void> {
    requireSuccess(await this.client.request({ type: "kill", activeSessionId }), "episode session kill");
  }
  async deleteSaved(sessionFile: string): Promise<void> {
    const data = requireSuccess(
      await this.client.request({ type: "delete_saved_session", sessionPath: sessionFile }),
      "episode saved-session delete",
    );
    if (!data || typeof data !== "object" || (data as { ok?: unknown }).ok !== true) {
      const error = data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : "daemon did not confirm deletion";
      throw new Error(`episode saved-session delete failed: ${error}`);
    }
  }
  async createFresh(options: { worktree: string; sessionName: string; model?: { provider: string; id: string }; onAllocated?: (identity: { sessionId: string; sessionFile: string }) => void | Promise<void> }): Promise<PublishedSession> {
    if (!this.SessionManager) throw new Error("Episode publication is missing the runtime SessionManager");
    const manager = this.SessionManager.create(options.worktree);
    const sessionFile = manager.getSessionFile();
    if (!sessionFile) throw new Error("Prime Agent created an in-memory Episode session");
    const sessionId = manager.getSessionId();
    manager.flushNow();
    if (!existsSync(sessionFile)) throw new Error("Prime Agent did not persist the allocated Episode session");
    try { await options.onAllocated?.({ sessionId, sessionFile }); }
    catch (error) { rmSync(sessionFile, { force: true }); throw error; }
    try { return await this.openResident({ ...options, sessionFile, sessionId }, options.sessionName); }
    catch (error) {
      throw new EpisodeStateUncertainError(`Fresh Episode publication did not complete. Preserved allocated session ${sessionFile} for exact reconciliation.`, { cause: error });
    }
  }
  async reopen(options: { sessionFile: string; sessionId: string; worktree: string; model?: { provider: string; id: string } }): Promise<PublishedSession> {
    // A saved session is selected by file, not by a mutable name that may be reserved elsewhere.
    try { return await this.openResident(options); }
    catch (error) {
      if (isUncertainMutation(error)) throw new EpisodeStateUncertainError("Episode route publication may have succeeded; durable resources were preserved.", { cause: error });
      throw error;
    }
  }
  async deliverExecute(activeSessionId: string, prompt: string): Promise<ExecuteDeliveryObservation> {
    const delivery: ExecuteDeliveryObservation = { activeSessionId, execute: { outcome: "not_attempted" } };
    try {
      await this.deliverQueuedPrompt(activeSessionId, prompt, "execute delivery", (stage) => { delivery.execute = stage; });
      return delivery;
    } catch (cause) {
      const message = `Execute delivery ${delivery.execute.outcome}; inspect before another transition.`;
      const error = isUncertainMutation(cause)
        ? new EpisodeStateUncertainError(message, { cause })
        : new Error(message, { cause });
      throw Object.assign(error, { delivery });
    }
  }
  private async deliverQueuedPrompt(activeSessionId: string, message: string, operation: string, observe: (stage: HandoffDeliveryStage) => void): Promise<void> {
    let response: DaemonResponse | undefined;
    try {
      response = await this.client.request({ type: "prompt", activeSessionId, message,
        streamingBehavior: "followUp", queueIfBusy: true, expandPromptTemplates: false, source: "extension" });
      requireSuccess(response, operation);
      observe({ outcome: "admitted", ...(response.transport ? { transport: response.transport } : {}) });
    } catch (error) {
      const transport = errorTransport(error);
      observe({
        outcome: isUncertainMutation(error) ? "uncertain" : response?.success === false ? "refused" : "failed",
        ...(transport ? { transport } : {}),
      });
      throw error;
    }
  }
  async deliverHandoff(activeSessionId: string, handoffPrompt: string, executePrompt: string, onHandoffAdmitted?: () => void | Promise<void>, queueHandoffIfBusy = false): Promise<void | HandoffDeliveryObservation> {
    if (queueHandoffIfBusy) {
      const delivery: HandoffDeliveryObservation = {
        activeSessionId, first: { outcome: "not_attempted" },
        callback: onHandoffAdmitted ? "not_attempted" : "not_required",
        followUp: { outcome: "not_attempted" },
      };
      const deliver = (stage: "first" | "followUp", message: string): Promise<void> =>
        this.deliverQueuedPrompt(activeSessionId, message, stage === "first" ? "handoff delivery" : "execute follow-up delivery",
          (observation) => { delivery[stage] = observation; });
      let failure: unknown;
      let failedStage: "first" | "callback" | "followUp";
      try {
        const admission = await admitWorkflowChain({
          deliverFirst: () => deliver("first", handoffPrompt),
          ...(onHandoffAdmitted ? { afterFirst: async () => {
            try { await onHandoffAdmitted(); delivery.callback = "completed"; }
            catch (error) { delivery.callback = "failed"; throw error; }
          } } : {}),
          deliverFollowUp: () => deliver("followUp", executePrompt),
        });
        if (admission.ok) return delivery;
        failure = admission.error;
        failedStage = admission.stage;
      } catch (error) {
        // admitWorkflowChain deliberately leaves the factual callback outside
        // delivery catches. It may have partial effects; never queue or retry.
        failure = error;
        failedStage = "callback";
      }
      const message = failedStage === "callback"
        ? "Handoff was admitted, but factual callback failed; execute follow-up was not attempted."
        : `${failedStage === "first" ? "Handoff" : "Execute follow-up"} delivery ${delivery[failedStage].outcome}; inspect before another transition.`;
      const error = isUncertainMutation(failure)
        ? new EpisodeStateUncertainError(message, { cause: failure })
        : failedStage === "followUp" ? new HandoffFollowUpRejectedError(message, { cause: failure })
        : new Error(message, { cause: failure });
      throw Object.assign(error, { delivery });
    }
    const admission = await admitWorkflowChain({
      deliverFirst: async () => requireSuccess(await this.client.request({ type: "prompt", activeSessionId, message: handoffPrompt, ...(queueHandoffIfBusy ? { streamingBehavior: "followUp", queueIfBusy: true } : { queueIfBusy: false }), expandPromptTemplates: false, source: "extension" }), "handoff delivery"),
      afterFirst: onHandoffAdmitted,
      deliverFollowUp: async () => requireSuccess(await this.client.request({ type: "prompt", activeSessionId, message: executePrompt, streamingBehavior: "followUp", queueIfBusy: true, expandPromptTemplates: false, source: "extension" }), "execute follow-up delivery"),
    });
    if (admission.ok) return;
    const cause = admission.error;
    if (isUncertainMutation(cause)) {
      const message = admission.stage === "first"
        ? "Handoff admission is uncertain; inspect before another transition."
        : "Execute follow-up admission is uncertain after handoff; inspect before another transition.";
      throw new EpisodeStateUncertainError(message, { cause });
    }
    if (admission.stage === "first") throw cause;
    throw new HandoffFollowUpRejectedError(`Handoff was admitted, but canonical execute follow-up could not be queued: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
  close(): void { this.client.close(); }
  private async openResident(options: { sessionFile: string; sessionId: string; worktree: string; model?: { provider: string; id: string } }, freshName?: string): Promise<PublishedSession> {
    const data = requireSuccess(await this.client.request({
      type: "create", sessionPath: options.sessionFile, lifecycle: "resident", ...(freshName === undefined ? {} : { name: freshName }),
      launchEnv: daemonLaunchEnvironment(), config: { cwd: options.worktree, ...(options.model ? { provider: options.model.provider, model: options.model.id } : {}) },
    }, 120_000), "episode publication") as SessionSummary | undefined;
    const activeSessionId = data?.activeSessionId ?? data?.id;
    if (!activeSessionId) throw new EpisodeStateUncertainError("Episode publication succeeded without a usable active-session identity");
    const matches = data?.sessionId === options.sessionId && samePath(data.sessionFile, options.sessionFile)
      && samePath(data.cwd, options.worktree) && (freshName === undefined || data.sessionName === freshName);
    if (!matches) throw new EpisodeStateUncertainError("Episode publication returned mismatched identity; resources were preserved");
    return { activeSessionId, sessionId: data.sessionId!, sessionFile: data.sessionFile! };
  }
}

type JsonObject = Record<string, unknown>;
function object(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} is malformed`);
  return value as JsonObject;
}
function stringField(value: JsonObject, field: string, label: string): string {
  if (typeof value[field] !== "string" || value[field] === "") throw new Error(`${label}.${field} is malformed`);
  return value[field] as string;
}
function runOrcaCommand(args: string[]): string {
  return execFileSync("orca", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
function commandIsDefinitelyMissing(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}
export class CliOrcaAdapter implements OrcaAdapter {
  private readonly runner: (args: string[]) => string;
  constructor(runner: (args: string[]) => string = runOrcaCommand) { this.runner = runner; }
  private json(args: string[], label: string): JsonObject {
    let raw: string;
    try { raw = this.runner([...args, "--json"]); }
    catch (error) { throw error; }
    let envelope: JsonObject;
    try { envelope = object(JSON.parse(raw), label); }
    catch (error) { throw new Error(`${label} returned malformed JSON: ${error instanceof Error ? error.message : String(error)}`); }
    if (envelope.ok !== true) throw new Error(`${label} failed: ${typeof envelope.error === "string" ? envelope.error : "unknown error"}`);
    return object(envelope.result, `${label}.result`);
  }
  private readyLocalSetups(projectRoot: string, localResult: JsonObject): OrcaProjectSetup[] {
    const localRows = Array.isArray(localResult.setups) ? localResult.setups.map((value) => object(value, "Orca setup")) : [];
    let canonicalRoot: string;
    try {
      if (!statSync(projectRoot).isDirectory()) return [];
      canonicalRoot = realpathSync(projectRoot);
    } catch { return []; }
    const localProjects = localRows.filter((row) => {
      if (typeof row.path !== "string") return false;
      try { return statSync(row.path).isDirectory() && realpathSync(row.path) === canonicalRoot; }
      catch { return false; }
    });
    if (localProjects.length === 0) return [];
    const projectIds = new Set(localProjects.map((row) => stringField(row, "projectId", "Orca setup")));
    if (projectIds.size !== 1) throw new Error("Orca has conflicting project identities for the exact local path");
    return localProjects
      .filter((row) => row.setupState === "ready")
      .map((row) => this.setup(row, "local", "local"));
  }
  async listReadySetups(projectRoot: string): Promise<OrcaProjectSetup[]> {
    // Retained creation has the same missing-only fallback as task placement.
    // Runtime failures and malformed inventory must not select local fallback.
    return this.listReadyTaskPlacementSetups(projectRoot);
  }
  async listReadyTaskPlacementSetups(projectRoot: string): Promise<OrcaProjectSetup[]> {
    let localResult: JsonObject;
    try { localResult = this.json(["project", "setups"], "Orca project setup inventory"); }
    catch (error) {
      if (commandIsDefinitelyMissing(error)) {
        throw new OrcaUnavailableError("Orca CLI is absent before task Episode placement", { cause: error });
      }
      throw error;
    }
    return this.readyLocalSetups(projectRoot, localResult);
  }
  async createWorktree(options: { setup: OrcaProjectSetup; name: string; baseRef: string }): Promise<OrcaWorktree> {
    try {
      const result = this.json([
        "worktree", "create", "--project-host-setup", options.setup.id, "--name", options.name,
        "--no-parent", "--setup", "skip", "--base-branch", options.baseRef,
      ], "Orca worktree creation");
      return this.worktree(object(result.worktree, "Orca worktree"));
    } catch (error) {
      throw new OrcaMutationUncertainError("Orca worktree creation", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }
  async showWorktree(worktreeId: string, _routingEnvironmentId?: string): Promise<OrcaWorktree> {
    const result = this.json(["worktree", "show", "--worktree", `id:${worktreeId}`], "Orca worktree lookup");
    return this.worktree(object(result.worktree ?? result, "Orca worktree"));
  }
  async launchTaskTerminal(options: { worktreeId: string; model: { provider: string; id: string }; routingEnvironmentId?: string }): Promise<string> {
    const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
    const command = `prime-agent --provider ${quote(options.model.provider)} --model ${quote(options.model.id)}`;
    try {
      const result = this.json([
        "terminal", "create", "--worktree", `id:${options.worktreeId}`, "--command", command,
      ], "Orca task Episode terminal launch");
      return stringField(object(result.terminal, "Orca task Episode terminal"), "handle", "Orca task Episode terminal");
    } catch (error) {
      throw new OrcaMutationUncertainError("Orca task Episode terminal launch", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }
  async createLaunchAutomation(options: { worktreeId: string; name: string; prompt: string; routingEnvironmentId?: string }): Promise<string> {
    try {
      const result = this.json([
        "automations", "create", "--name", options.name, "--trigger", "weekly", "--day", "0", "--time", "23:59",
        "--prompt", options.prompt, "--provider", "prime-agent", "--workspace", `id:${options.worktreeId}`,
        "--reuse-session", "--disabled",
      ], "Orca launch automation creation");
      return stringField(object(result.automation, "Orca automation"), "id", "Orca automation");
    } catch (error) {
      throw new OrcaMutationUncertainError("Orca launch automation creation", error instanceof Error ? error.message : String(error), { cause: error });
    }
  }
  async runAutomation(id: string, _routingEnvironmentId?: string): Promise<string> {
    try {
      const result = this.json(["automations", "run", "--id", id], "Orca launch automation run");
      return stringField(object(result.run, "Orca automation run"), "id", "Orca automation run");
    } catch (error) { throw new OrcaMutationUncertainError("Orca launch automation run", error instanceof Error ? error.message : String(error), { cause: error }); }
  }
  async removeAutomation(id: string, _routingEnvironmentId?: string): Promise<void> {
    try { this.json(["automations", "remove", "--id", id], "Orca launch automation removal"); }
    catch (error) { throw new OrcaMutationUncertainError("Orca launch automation removal", error instanceof Error ? error.message : String(error), { cause: error }); }
  }
  async listTerminals(worktreeId: string, _routingEnvironmentId?: string): Promise<OrcaTerminal[]> {
    const result = this.json(["terminal", "list", "--worktree", `id:${worktreeId}`, "--include-visual-layouts"], "Orca terminal inventory");
    const layouts = Array.isArray(result.visualLayouts) ? result.visualLayouts : [];
    const layoutContains = (value: unknown, handle: string): boolean => {
      if (!value || typeof value !== "object") return false;
      if (Array.isArray(value)) return value.some((entry) => layoutContains(entry, handle));
      const row = value as JsonObject;
      return row.handle === handle || Object.values(row).some((entry) => layoutContains(entry, handle));
    };
    return (Array.isArray(result.terminals) ? result.terminals : []).map((value) => {
      const row = object(value, "Orca terminal");
      const handle = stringField(row, "handle", "Orca terminal");
      return {
        handle,
        worktreeId: stringField(row, "worktreeId", "Orca terminal"),
        connected: row.connected === true,
        writable: row.writable === true,
        visible: layouts.some((layout) => {
          const item = layout && typeof layout === "object" && !Array.isArray(layout) ? layout as JsonObject : undefined;
          return item?.worktreeId === worktreeId && layoutContains(item, handle);
        }),
        ...(typeof row.agentIdentity === "string" ? { agentIdentity: row.agentIdentity } : {}),
        ...(typeof row.tabId === "string" ? { tabId: row.tabId } : {}),
        ...(typeof row.leafId === "string" ? { leafId: row.leafId } : {}),
        ...(typeof row.worktreePath === "string" ? { worktreePath: row.worktreePath } : {}),
      };
    });
  }
  async readTerminalScreen(handle: string, _routingEnvironmentId?: string): Promise<{ source: string; text: string }> {
    const result = this.json(["terminal", "read", "--terminal", handle, "--screen"], "Orca terminal screen");
    const terminal = object(result.terminal, "Orca terminal screen");
    const tail = Array.isArray(terminal.tail) && terminal.tail.every((line) => typeof line === "string") ? terminal.tail as string[] : [];
    return { source: typeof terminal.source === "string" ? terminal.source : "", text: tail.join("\n") };
  }
  private setup(row: JsonObject, environmentLabel: string, hostId: string, routingEnvironmentId?: string): OrcaProjectSetup {
    return {
      id: stringField(row, "id", "Orca setup"), projectId: stringField(row, "projectId", "Orca setup"),
      hostId, path: stringField(row, "path", "Orca setup"),
      displayName: typeof row.displayName === "string" && row.displayName ? row.displayName : String(row.projectId),
      environmentLabel, ...(typeof row.platform === "string" ? { platform: row.platform } : {}),
      ...(routingEnvironmentId ? { routingEnvironmentId } : {}),
    };
  }
  private worktree(row: JsonObject): OrcaWorktree {
    const identity = object(row.identity, "Orca worktree identity");
    return {
      id: stringField(row, "id", "Orca worktree"), identity: stringField(identity, "key", "Orca worktree identity"),
      path: stringField(row, "path", "Orca worktree"),
      branch: stringField(row, "branch", "Orca worktree").replace(/^refs\/heads\//, ""),
      head: stringField(row, "head", "Orca worktree"),
      projectSetupId: stringField(row, "projectHostSetupId", "Orca worktree"),
    };
  }
}

function samePath(a: string | undefined, b: string): boolean {
  return typeof a === "string" && resolve(a) === resolve(b);
}
export type BlockedWorkflowAuthority =
  | { mode: "task"; provider: "backlog"; taskId: string; taskPath: string; projectRoot: string }
  | {
      mode: "task";
      provider: "beads";
      taskId: string;
      projectRoot: string;
      providerRevision: string;
      taskEvidence: Record<string, unknown>;
    }
  | { mode: "folder"; projectRoot: string };

/**
 * Select blocked-workflow authority before any skill follows folder fallback.
 * A task tag is only a candidate binding; active version-2 ownership and its
 * exact top-level owner remain authoritative.
 */
export function resolveBlockedWorkflowAuthority(
  rawTaskId: string | undefined,
  ctx: ExtensionContext,
  dependencies: TaskEpisodeHandoffDependencies = {},
): BlockedWorkflowAuthority {
  const git = dependencies.git ?? new CliGitAdapter();
  const store = dependencies.ownership ?? defaultOwnershipStore;
  const runner = dependencies.taskRunner ?? new ProcessCommandRunner();
  const projectRoot = git.repositoryRoot(ctx.cwd);
  const record = store.read(projectRoot, ctx.sessionManager.getSessionId());
  // Persisted ownership decides before prompt text. A version-1 record keeps
  // the retained folder workflow even if a stale or conflicting task tag is
  // present; the tag is not parsed as a binding in that mode.
  if (record && isLegacyEpisodeOwnership(record)) {
    return { mode: "folder", projectRoot };
  }
  const requestedTaskId = rawTaskId?.trim();
  if (requestedTaskId !== undefined
    && (!requestedTaskId || /\s/.test(requestedTaskId) || requestedTaskId.startsWith("-"))) {
    throw new Error("Blocked workflow requires one exact canonical task ID");
  }
  if (!record) {
    if (requestedTaskId !== undefined) {
      throw new Error("Task-bound blocked workflow requires active version-2 Episode ownership");
    }
    return { mode: "folder", projectRoot };
  }
  if (record.status !== "active") {
    throw new Error(`Task-native blocked workflow requires active ownership; found ${record.status}`);
  }
  if (requestedTaskId !== undefined && record.taskId !== requestedTaskId) {
    throw new Error("Task-bound blocked workflow does not match the exact owned provider task");
  }
  if (!samePath(projectRoot, realpathSync(ctx.cwd))) {
    throw new Error("Task-native blocked workflow must run from the repository root");
  }
  const project = resolveNearestProjectRoot(ctx.cwd, process.env.HOME ?? "", runner);
  if (!samePath(project.root, projectRoot)
    || project.kind === "linked-worktree") {
    throw new Error("Task-native blocked workflow must run from the canonical primary checkout");
  }
  taskIntegrationBranch(git, projectRoot, effectiveTaskEpisodeIntegrationBranch(record));
  if (!ctx.sessionManager.getSessionFile()) {
    throw new Error("Task-native blocked workflow requires a persisted owner session");
  }
  exactAllocatableTaskRecord(record, record.taskId, ctx.sessionManager.getSessionId());
  if (isBeadsTaskEpisodeOwnership(record)) {
    return {
      mode: "task",
      provider: "beads",
      taskId: record.taskId,
      projectRoot,
      providerRevision: record.providerRevision,
      taskEvidence: record.taskEvidence,
    };
  }
  if (!isBacklogTaskEpisodeOwnership(record)) {
    throw new Error("Task-native blocked workflow found unsupported provider ownership");
  }
  return {
    mode: "task",
    provider: "backlog",
    taskId: record.taskId,
    taskPath: record.taskPath,
    projectRoot,
  };
}

function sessionIsBusy(session: SessionSummary): boolean {
  return session.isSessionActive === true || session.isStreaming === true || session.isCompacting === true || (session.queuedCount ?? 0) > 0;
}
function sessionRuntimeRoute(session: SessionSummary): string | undefined {
  return session.activeSessionId ?? session.id;
}
function assertEpisodeStateIdentity(state: EpisodeSessionState, identity: EpisodeOwnershipRecord, activeSessionId: string): void {
  const matches = state.activeSessionId === activeSessionId && state.sessionId === identity.episodeId && samePath(state.sessionFile, identity.episodeSessionFile);
  if (!matches) throw new Error("Episode state does not match the durable owned identity");
}
function assertIdleEpisodeState(state: EpisodeSessionState, identity: EpisodeOwnershipRecord, activeSessionId: string): void {
  assertEpisodeStateIdentity(state, identity, activeSessionId);
  const actions = state.sessionActions;
  const idle = state.isSessionActive === false && state.isStreaming === false && state.isCompacting === false
    && state.isBashRunning === false && state.isRunningTools === false && state.hasRunningRlmChildren === false
    && state.unfinishedActionCount === 0 && actions?.queuedCount === 0
    && Array.isArray(actions.steering) && actions.steering.length === 0
    && Array.isArray(actions.followUps) && actions.followUps.length === 0 && actions.active == null;
  if (!idle) throw new Error("Owned Episode is not quiescent; handoff requires no active turn, tools, compaction, children, or queued actions");
}
export interface ActiveTaskEpisodeContinuityProof {
  ownerSessionId: string;
  expectedPreviousEpisodeActiveSessionId: string;
  verifiedCurrentEpisodeActiveSessionId: string;
}

export interface ActiveTaskEpisodeContinuityDependencies {
  git?: GitAdapter;
  filesystem?: FilesystemAdapter;
  publisher?: SessionPublisher;
  orca?: OrcaAdapter;
}

/** Read-only proof that active task Episodes still have their exact durable,
 * idle runtime and provider-independent resource identity. */
export async function verifyActiveTaskEpisodeContinuity(
  repo: string,
  records: readonly TaskEpisodeOwnershipRecord[],
  dependencies: ActiveTaskEpisodeContinuityDependencies = {},
): Promise<ActiveTaskEpisodeContinuityProof[]> {
  const git = dependencies.git ?? new CliGitAdapter();
  const filesystem = dependencies.filesystem ?? new NodeFilesystemAdapter();
  const orca = dependencies.orca ?? new CliOrcaAdapter();
  const publisher = dependencies.publisher ?? new PrimeSessionPublisher();
  const closePublisher = dependencies.publisher === undefined;
  try {
    const sessions = await publisher.list();
    const proofs: ActiveTaskEpisodeContinuityProof[] = [];
    for (const record of records) {
      if (record.version !== 2 || record.status !== "active") throw new Error("Provider migration continuity requires exact active version-2 ownership");
      if (!record.worktree || !filesystem.exists(record.worktree) || !git.worktrees(repo).some(entry => samePath(entry.path, record.worktree))) {
        throw new Error("Provider migration Episode worktree is missing");
      }
      if (record.engine === "orca") {
        const current = await orca.showWorktree(record.worktreeId!, record.routingEnvironmentId);
        if (current.id !== record.worktreeId || current.identity !== record.worktreeIdentity
          || !samePath(current.path, record.worktree!) || current.projectSetupId !== record.projectSetupId) {
          throw new Error(`Provider migration Orca worktree evidence no longer matches active owner ${record.ownerSessionId}`);
        }
        const expectedHandles = record.terminalHandles ?? [record.terminalHandle!];
        const currentHandles = new Set((await orca.listTerminals(record.worktreeId!, record.routingEnvironmentId))
          .filter((terminal) => terminal.worktreeId === record.worktreeId && terminal.connected && terminal.writable && terminal.visible)
          .map((terminal) => terminal.handle));
        // The worktree inventory can also include unrelated shells.
        if (expectedHandles.length === 0 || expectedHandles.some((handle) => !currentHandles.has(handle))) {
          throw new Error(`Provider migration Orca terminal evidence no longer matches active owner ${record.ownerSessionId}`);
        }
      }
      const durableMatches = sessions.filter((session) => session.sessionId === record.episodeId);
      if (durableMatches.length !== 1) throw new Error(`Provider migration requires one durable Episode session for ${record.ownerSessionId}`);
      const session = durableMatches[0];
      if (!session.sessionFile || !samePath(session.sessionFile, record.episodeSessionFile!)
        || !session.cwd || !samePath(session.cwd, record.worktree!)) {
        throw new Error(`Provider migration durable session identity no longer matches active owner ${record.ownerSessionId}`);
      }
      const currentRoute = sessionRuntimeRoute(session);
      if (!currentRoute) throw new Error(`Provider migration durable session has no current route for ${record.ownerSessionId}`);
      if (currentRoute !== record.episodeActiveSessionId
        && sessions.some((candidate) => sessionRuntimeRoute(candidate) === record.episodeActiveSessionId)) {
        throw new Error(`Provider migration previous runtime route remains live for ${record.ownerSessionId}`);
      }
      if (sessionIsBusy(session)) throw new Error(`Provider migration requires idle Episode summary for ${record.ownerSessionId}`);
      assertIdleEpisodeState(await publisher.getState(currentRoute), record, currentRoute);
      proofs.push({
        ownerSessionId: record.ownerSessionId,
        expectedPreviousEpisodeActiveSessionId: record.episodeActiveSessionId!,
        verifiedCurrentEpisodeActiveSessionId: currentRoute,
      });
    }
    return proofs;
  } finally {
    if (closePublisher) publisher.close();
  }
}

function exactOwnedRecord(
  record: EpisodeOwnershipRecord,
  location: string,
  ownerSessionId: string,
): asserts record is LegacyEpisodeOwnershipRecord {
  if (!isLegacyEpisodeOwnership(record)) throw new Error("Existing task-native episode ownership conflicts with future-folder admission");
  if (record.sourceLocation !== location) throw new Error("Existing episode ownership conflicts on sourceLocation");
  if (record.ownerSessionId !== ownerSessionId) throw new Error("Existing episode ownership conflicts on ownerSessionId");
}
function exactAllocatableTaskRecord(
  record: EpisodeOwnershipRecord,
  taskId: string,
  ownerSessionId: string,
): asserts record is TaskEpisodeOwnershipRecord {
  if (!isTaskEpisodeOwnership(record)) throw new Error("Existing future-folder episode ownership conflicts with task-native allocation");
  if (record.taskId !== taskId) throw new Error("Existing episode ownership conflicts on taskId");
  if (record.ownerSessionId !== ownerSessionId) throw new Error("Existing episode ownership conflicts on ownerSessionId");
}

function exactOwnedTaskRecord(
  record: EpisodeOwnershipRecord,
  taskId: string,
  ownerSessionId: string,
): asserts record is LegacyBacklogTaskEpisodeOwnershipRecord | BacklogTaskEpisodeOwnershipRecord {
  exactAllocatableTaskRecord(record, taskId, ownerSessionId);
  if (!isBacklogTaskEpisodeOwnership(record)) {
    throw new Error("This task-native Episode lifecycle path does not yet admit Beads ownership");
  }
}

function exactOwnedTaskCleanupRecord(
  record: EpisodeOwnershipRecord,
  taskId: string,
  ownerSessionId: string,
): asserts record is TaskEpisodeOwnershipRecord {
  exactAllocatableTaskRecord(record, taskId, ownerSessionId);
}
function safeTaskLabel(taskId: string): string {
  const label = taskId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!label) throw new Error("Task-native Episode allocation could not derive a safe task label");
  return label;
}
function taskReservationHasResourceIdentity(record: TaskEpisodeOwnershipRecord): boolean {
  return [
    record.worktreeName, record.worktreeId, record.worktreeIdentity, record.worktree,
    record.branch, record.head, record.episodeId, record.episodeSessionFile,
    record.episodeActiveSessionId, record.terminalHandle, record.terminalHandles, record.launchAutomationName,
    record.launchAutomationId, record.launchRunId,
  ].some((value) => value !== undefined);
}
function validateWorktreeBinding(record: EpisodeOwnershipRecord, git: GitAdapter, filesystem: FilesystemAdapter, repo: string): void {
  if (!record.worktree || !record.branch || !filesystem.exists(record.worktree)) throw new Error("Episode ownership references a missing worktree");
  const worktree = git.worktrees(repo).find((entry) => samePath(entry.path, record.worktree));
  if (!worktree || worktree.branch !== record.branch) throw new Error("Episode ownership references a missing or different worktree");
}
function validateWorktreeRecord(record: EpisodeOwnershipRecord, git: GitAdapter, filesystem: FilesystemAdapter, repo: string): void {
  validateWorktreeBinding(record, git, filesystem, repo);
  if (isLegacyEpisodeOwnership(record) && record.status === "active") {
    const files = activeLegacyPlanFiles(record.worktree!);
    if (!filesystem.hasActiveLegacyPlanFiles(record.worktree!) || !files) {
      throw new Error("Legacy Episode ownership is not live: the recorded worktree is missing its readable non-empty active specification and implementation plan");
    }
    assertGrandfatheredLegacySpecificationFile(repo, record.sourceLocation, files.specification);
  }
}
async function durableSession(record: EpisodeOwnershipRecord, publisher: SessionPublisher): Promise<SessionSummary> {
  const sessions = await publisher.list();
  const session = sessions.find((entry) => entry.sessionId === record.episodeId && samePath(entry.sessionFile, record.episodeSessionFile!));
  if (!session) throw new Error("Episode ownership references a missing or different durable session");
  return session;
}
async function selectSetup(setups: OrcaProjectSetup[], host: string | undefined, ctx: ExtensionContext): Promise<OrcaProjectSetup> {
  if (setups.length === 0) throw new Error("No ready Orca project-host setup exists for this project");
  let selected: OrcaProjectSetup | undefined;
  if (host !== undefined) {
    const match = /^id:([0-9a-f-]+)$/.exec(host);
    if (!match) throw new Error("Host selection must use --host id:<project-host-setup-id>");
    selected = setups.find((setup) => setup.id === match[1]);
    if (!selected) throw new Error(`No ready Orca project-host setup matches ${host}`);
  } else if (setups.length === 1) {
    selected = setups[0];
  } else {
    if (!ctx.hasUI) throw new Error("Multiple ready Orca project locations require --host id:<project-host-setup-id> in noninteractive mode");
    const labels = setups.map((setup) => [setup.displayName, setup.environmentLabel, setup.platform, setup.path, `[id:${setup.id}]`].filter(Boolean).join(" — "));
    const chosen = await ctx.ui.select("Select Episode location", labels);
    if (!chosen) throw new Error("Episode location selection was cancelled; nothing was created");
    selected = setups[labels.indexOf(chosen)];
  }
  if (!selected) throw new Error("Episode location selection did not resolve a setup");
  if (selected.hostId !== "local" || selected.routingEnvironmentId) {
    throw new Error("Remote Episode placement is disabled until exact approved-bundle transport is proven end to end");
  }
  return selected;
}
export interface TaskEpisodePlacementInventory {
  listReadyTaskPlacementSetups(projectRoot: string): Promise<OrcaProjectSetup[]>;
}
export interface TaskEpisodePlacementDependencies {
  orca?: TaskEpisodePlacementInventory;
}

/**
 * Resolve task-native Episode placement before any task, Git, ownership, or
 * resource mutation. Local worktree fallback is allowed only when Orca
 * inventory is proven unavailable and no explicit setup was requested.
 */
export async function resolveTaskEpisodePlacement(
  projectRoot: string,
  host: string | undefined,
  ctx: ExtensionContext,
  dependencies: TaskEpisodePlacementDependencies = {},
): Promise<TaskEpisodeAdmissionOptions> {
  const orca = dependencies.orca ?? new CliOrcaAdapter();
  let setups: OrcaProjectSetup[];
  try {
    setups = await orca.listReadyTaskPlacementSetups(projectRoot);
  } catch (error) {
    if (!(error instanceof OrcaUnavailableError)) throw error;
    if (host) {
      throw new Error(`Explicit Episode host ${host} could not be resolved because Orca inventory is unavailable`);
    }
    return { engine: "local" };
  }
  const setup = await selectSetup(setups, host, ctx);
  return {
    engine: "orca",
    projectSetupId: setup.id,
    ...(setup.routingEnvironmentId ? { routingEnvironmentId: setup.routingEnvironmentId } : {}),
  };
}

async function reservedTaskSetup(
  record: TaskEpisodeOwnershipRecord,
  repo: string,
  orca: OrcaAdapter,
): Promise<OrcaProjectSetup> {
  const setups = await orca.listReadySetups(repo);
  const setup = setups.find((candidate) => candidate.id === record.projectSetupId);
  if (!setup) throw new EpisodeStateUncertainError("Reserved Orca project setup is no longer ready; no allocation was attempted");
  if (setup.hostId !== "local" || setup.routingEnvironmentId) {
    throw new EpisodeStateUncertainError("Reserved task-native Episode placement is no longer an approved local setup");
  }
  if (record.routingEnvironmentId !== setup.routingEnvironmentId) {
    throw new EpisodeStateUncertainError("Reserved Orca routing identity changed before task-native allocation");
  }
  return setup;
}
function newRecord(options: {
  selected: { slug: string; location: string };
  ownerSessionId: string;
  operationId: string;
  engine: "orca" | "local";
  baseRef: string;
  bundleDigest: string;
  setup?: OrcaProjectSetup;
  worktreeName: string;
}): LegacyEpisodeOwnershipRecord {
  const now = new Date().toISOString();
  return {
    version: 1, status: "provisioning", operationId: options.operationId, engine: options.engine,
    ownerSessionId: options.ownerSessionId, sourceLocation: options.selected.location, slug: options.selected.slug,
    baseRef: options.baseRef, bundleDigest: options.bundleDigest, createdAt: now, updatedAt: now, worktreeName: options.worktreeName,
    ...(options.setup ? { projectSetupId: options.setup.id, ...(options.setup.routingEnvironmentId ? { routingEnvironmentId: options.setup.routingEnvironmentId } : {}) } : {}),
  };
}
function updated<T extends EpisodeOwnershipRecord>(record: T, patch: Partial<T>): T {
  return { ...record, ...patch, updatedAt: new Date().toISOString() };
}
function markUncertain<T extends EpisodeOwnershipRecord>(store: EpisodeOwnershipStore, repo: string, record: T, error: unknown): T {
  const uncertain = updated(record, {
    status: "uncertain",
    uncertaintyReason: error instanceof Error ? error.message : String(error),
  });
  try { store.write(repo, uncertain); } catch { /* preserve the last durable provisioning checkpoint */ }
  return uncertain;
}
async function waitForOrcaBinding(options: {
  before: Set<string>; worktree: OrcaWorktree; publisher: SessionPublisher; orca: OrcaAdapter;
  routingEnvironmentId?: string; wait: (ms: number) => Promise<void>; attempts: number;
  expectedHandle?: string; requestedProvider?: string;
}): Promise<{ published: PublishedSession; terminal: OrcaTerminal }> {
  for (let attempt = 0; attempt < options.attempts; attempt += 1) {
    const sessions = await options.publisher.list();
    const candidates = sessions.filter((session) => session.sessionId && !options.before.has(session.sessionId)
      && samePath(session.cwd, options.worktree.path) && session.sessionFile);
    const inventory = await options.orca.listTerminals(options.worktree.id, options.routingEnvironmentId);
    const visibleTerminals = inventory.filter((terminal) => terminal.worktreeId === options.worktree.id
      && terminal.connected && terminal.writable && terminal.agentIdentity === "prime-agent" && terminal.visible
      && Boolean(terminal.tabId) && Boolean(terminal.leafId) && samePath(terminal.worktreePath, options.worktree.path));
    if (options.expectedHandle && visibleTerminals.some((terminal) => terminal.handle !== options.expectedHandle)) {
      throw new EpisodeStateUncertainError("Orca launch found a different Prime Agent terminal in the task Episode worktree");
    }
    const terminals: OrcaTerminal[] = [];
    for (const terminal of visibleTerminals) {
      try {
        const screen = await options.orca.readTerminalScreen(terminal.handle, options.routingEnvironmentId);
        if (screen.source === "screen" && screen.text.includes("← manage")) terminals.push(terminal);
      } catch { /* provider readiness can appear on a later bounded attempt */ }
    }
    if (candidates.length > 1 || visibleTerminals.length > 1 || terminals.length > 1) throw new EpisodeStateUncertainError("Orca launch produced multiple candidate Episode sessions or terminals");
    if (candidates.length === 1 && terminals.length === 1) {
      const session = candidates[0];
      return {
        published: { activeSessionId: session.activeSessionId ?? session.id ?? "", sessionId: session.sessionId!, sessionFile: session.sessionFile! },
        terminal: terminals[0],
      };
    }
    await options.wait(500);
  }
  if (options.requestedProvider) {
    throw new EpisodeStateUncertainError(`Orca did not expose a bindable Episode on requested LLM provider ${options.requestedProvider}; initial execute was not sent`);
  }
  throw new EpisodeStateUncertainError("Timed out binding the fresh Prime Agent session and connected Orca tab at the exact Episode CWD");
}
async function reopenIfNeeded<T extends EpisodeOwnershipRecord>(
  record: T,
  session: SessionSummary,
  ctx: ExtensionContext,
  publisher: SessionPublisher,
  store: EpisodeOwnershipStore,
  repo: string,
): Promise<{ record: T; activeSessionId: string }> {
  let activeSessionId = session.activeSessionId;
  let current = record;
  if (!activeSessionId) {
    const model = ctx.model ? { provider: ctx.model.provider, id: ctx.model.id } : undefined;
    const reopened = await publisher.reopen({ sessionFile: record.episodeSessionFile!, sessionId: record.episodeId!, worktree: record.worktree!, model });
    activeSessionId = reopened.activeSessionId;
  }
  if (!activeSessionId) throw new EpisodeStateUncertainError("Episode has no usable active routing identity");
  if (record.episodeActiveSessionId !== activeSessionId) {
    current = updated(record, { episodeActiveSessionId: activeSessionId });
    store.write(repo, current);
  }
  return { record: current, activeSessionId };
}

type PreparedEpisodeHandoff = {
  record: EpisodeOwnershipRecord;
  activeSessionId: string;
  handoffPrompt: string;
  executePrompt: string;
  observationReference?: TaskHandoffObservationReference;
};

interface EpisodeHandoffPromptIdentity {
  legacySnapshot?: boolean;
  taskId?: string;
  requireExactCwd?: boolean;
  /** Exact factual provider observations for the existing Episode LLM. */
  providerTaskObservation?: string;
  appendEntry?: (customType: string, data: unknown) => void;
}

function providerTaskObservationBlock(observation: string): string {
  return `

<provider-task-observation>
${observation}
</provider-task-observation>
`;
}

async function prepareOwnedEpisodeHandoff(
  record: EpisodeOwnershipRecord,
  guidance: string,
  repo: string,
  ctx: ExtensionContext,
  git: GitAdapter,
  filesystem: FilesystemAdapter,
  orca: OrcaAdapter,
  publisher: SessionPublisher,
  store: EpisodeOwnershipStore,
  promptIdentity: EpisodeHandoffPromptIdentity,
): Promise<PreparedEpisodeHandoff> {
  if (record.status !== "active") throw new Error(`Episode ownership is ${record.status}; inspect it before handoff`);
  if (isTaskEpisodeOwnership(record)) taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
  validateWorktreeRecord(record, git, filesystem, repo);
  if (record.engine === "orca") {
    const worktree = await orca.showWorktree(record.worktreeId!, record.routingEnvironmentId);
    if (worktree.identity !== record.worktreeIdentity || !samePath(worktree.path, record.worktree!)) {
      throw new Error("Orca worktree identity no longer matches Episode ownership");
    }
  }
  const session = await durableSession(record, publisher);
  if (promptIdentity.requireExactCwd && (!session.cwd || !samePath(session.cwd, record.worktree!))) {
    throw new Error("Episode durable session is not rooted at the owned worktree");
  }
  if (!promptIdentity.taskId && sessionIsBusy(session)) throw new Error("Owned Episode is busy; handoff requires an idle Episode with an empty queue");
  const location = promptIdentity.taskId
    ? { tag: "operator-episode-task", value: promptIdentity.taskId }
    : undefined;
  let handoffPrompt = canonicalWorkflowPrompt(record.worktree!, "handoff", {
    guidance: guidance.trim(),
    legacySnapshot: promptIdentity.legacySnapshot,
    location,
    ownerSessionId: record.ownerSessionId,
  });
  if (!handoffPrompt) throw new Error("Episode worktree is missing .prime-claw/workflows/handoff.md");
  let executePrompt = canonicalWorkflowPrompt(record.worktree!, "execute", {
    legacySnapshot: promptIdentity.legacySnapshot,
    location,
    ownerSessionId: record.ownerSessionId,
  });
  if (!executePrompt) throw new Error("Episode worktree is missing .agents/skills/execute/SKILL.md");
  if (isTaskEpisodeOwnership(record)) taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
  const route = await reopenIfNeeded(record, session, ctx, publisher, store, repo);
  const state = await publisher.getState(route.activeSessionId);
  let observationReference: TaskHandoffObservationReference | undefined;
  if (promptIdentity.taskId) {
    assertEpisodeStateIdentity(state, route.record, route.activeSessionId);
    // The first preflight gathers identity only. Capture once, after complete
    // provider facts are ready, before either canonical prompt is dispatched.
    if (promptIdentity.providerTaskObservation && isTaskEpisodeOwnership(route.record)) {
      if (route.record.engine === "orca") await reservedTaskSetup(route.record, repo, orca);
      observationReference = retainTaskHandoffObservation(
        ctx, route.record, route.activeSessionId,
        JSON.parse(promptIdentity.providerTaskObservation), { session, state }, promptIdentity.appendEntry,
      );
      const observation = `\n\n<task-handoff-observation-reference>\n${JSON.stringify(observationReference)}\n</task-handoff-observation-reference>`;
      handoffPrompt += observation;
      executePrompt += observation;
    }
  } else {
    assertIdleEpisodeState(state, route.record, route.activeSessionId);
  }
  return { record: route.record, activeSessionId: route.activeSessionId, handoffPrompt, executePrompt, observationReference };
}

async function deliverOwnedEpisodeHandoff(
  record: EpisodeOwnershipRecord,
  guidance: string,
  repo: string,
  ctx: ExtensionContext,
  git: GitAdapter,
  filesystem: FilesystemAdapter,
  orca: OrcaAdapter,
  publisher: SessionPublisher,
  store: EpisodeOwnershipStore,
  promptIdentity: EpisodeHandoffPromptIdentity,
  onHandoffAdmitted?: () => void | Promise<void>,
): Promise<{ activeSessionId: string; observationReference?: TaskHandoffObservationReference; delivery?: HandoffDeliveryObservation }> {
  const prepared = await prepareOwnedEpisodeHandoff(
    record, guidance, repo, ctx, git, filesystem, orca, publisher, store, promptIdentity,
  );
  if (isTaskEpisodeOwnership(prepared.record)) taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(prepared.record));
  const delivery = await publisher.deliverHandoff(
    prepared.activeSessionId, prepared.handoffPrompt, prepared.executePrompt, onHandoffAdmitted, Boolean(promptIdentity.taskId),
  );
  return { activeSessionId: prepared.activeSessionId, observationReference: prepared.observationReference,
    ...(delivery ? { delivery } : {}) };
}

export async function restoreBlockedSpecEpisode(
  rawLocation: string,
  operatorConfirmed: boolean,
  ctx: ExtensionContext,
  dependencies?: EpisodeDependencies,
): Promise<BlockedLegacyRestoreResult> {
  const git = dependencies?.git ?? new CliGitAdapter();
  const filesystem = dependencies?.filesystem ?? new NodeFilesystemAdapter();
  const store = dependencies?.ownership ?? defaultOwnershipStore;
  const orca = dependencies?.orca ?? new CliOrcaAdapter();
  if (operatorConfirmed !== true) throw new Error("Blocked legacy recovery requires the operator's explicit unblock decision");
  const selected = resolveFutureLocationSyntax(ctx.cwd, rawLocation);
  if (!selected) throw new Error("Invalid future-plan source location");
  const repo = git.repositoryRoot(selected.projectRoot);
  if (!samePath(repo, realpathSync(ctx.cwd)) || git.branch(repo) !== "main") {
    throw new Error("Blocked legacy recovery must run from the canonical primary main checkout");
  }
  if ((ctx.sessionManager.getHeader().rlmDepth ?? 0) !== 0) {
    throw new Error("Blocked legacy recovery is available only from a top-level project Conversation");
  }
  const record = store.read(repo, ctx.sessionManager.getSessionId());
  if (!record) throw new Error(`No durable episode ownership exists for ${selected.location}`);
  exactOwnedRecord(record, selected.location, ctx.sessionManager.getSessionId());
  if (record.status !== "active") throw new Error(`Episode ownership is ${record.status}; blocked recovery requires active version-1 ownership`);
  validateWorktreeBinding(record, git, filesystem, repo);
  if (record.engine === "orca") {
    const current = await orca.showWorktree(record.worktreeId!, record.routingEnvironmentId);
    if (current.identity !== record.worktreeIdentity || !samePath(current.path, record.worktree!)) {
      throw new Error("Orca worktree identity no longer matches Episode ownership");
    }
  }
  if (filesystem.hasActiveLegacyPlanFiles(record.worktree!)) {
    throw new Error("Legacy Episode already has a live active plan pair; blocked recovery is not applicable");
  }

  const exactRecord = JSON.stringify(record);
  assertGrandfatheredLegacySpecificationFile(
    repo,
    record.sourceLocation,
    join(record.worktree!, ".ralph", "plans", "blocked", "SPECIFICATION.md"),
  );
  const restored = restoreBlockedLegacyPlanFiles(record.worktree!);
  assertGrandfatheredLegacySpecificationFile(repo, record.sourceLocation, restored.specification);
  const reloaded = store.read(repo, ctx.sessionManager.getSessionId());
  if (!reloaded) throw new Error("Episode ownership disappeared during blocked recovery");
  exactOwnedRecord(reloaded, selected.location, ctx.sessionManager.getSessionId());
  if (JSON.stringify(reloaded) !== exactRecord) throw new Error("Episode ownership changed during blocked recovery");
  validateWorktreeRecord(reloaded, git, filesystem, repo);
  if (reloaded.engine === "orca") {
    const current = await orca.showWorktree(reloaded.worktreeId!, reloaded.routingEnvironmentId);
    if (current.identity !== reloaded.worktreeIdentity || !samePath(current.path, reloaded.worktree!)) {
      throw new Error("Orca worktree identity changed during blocked recovery");
    }
  }
  return {
    restored: true,
    sourceLocation: reloaded.sourceLocation,
    episodeId: reloaded.episodeId!,
    worktree: reloaded.worktree!,
    specification: restored.specification,
    implementation: restored.implementation,
  };
}

export async function handoffSpecEpisode(
  rawLocation: string,
  guidance: string,
  ctx: ExtensionContext,
  dependencies?: EpisodeDependencies,
): Promise<EpisodeHandoffResult> {
  const git = dependencies?.git ?? new CliGitAdapter();
  const filesystem = dependencies?.filesystem ?? new NodeFilesystemAdapter();
  const store = dependencies?.ownership ?? defaultOwnershipStore;
  const orca = dependencies?.orca ?? new CliOrcaAdapter();
  let publisher = dependencies?.publisher;
  try {
    const selected = resolveFutureLocationSyntax(ctx.cwd, rawLocation);
    if (!selected) throw new Error("Invalid future-plan source location");
    const repo = git.repositoryRoot(selected.projectRoot);
    if (resolve(repo) !== resolve(selected.projectRoot)) throw new Error("The operation must run from the repository root");
    if ((ctx.sessionManager.getHeader().rlmDepth ?? 0) !== 0) throw new Error("Episode handoff is available only from a top-level project Conversation");
    const record = store.read(repo, ctx.sessionManager.getSessionId());
    if (!record) throw new Error(`No durable episode ownership exists for ${selected.location}`);
    exactOwnedRecord(record, selected.location, ctx.sessionManager.getSessionId());
    publisher ??= new PrimeSessionPublisher();
    const { activeSessionId } = await deliverOwnedEpisodeHandoff(
      record, guidance, repo, ctx, git, filesystem, orca, publisher, store,
      { legacySnapshot: true },
    );
    return {
      admitted: true,
      sourceLocation: selected.location,
      episodeId: record.episodeId!,
      episodeActiveSessionId: activeSessionId,
      handoffDelivery: "prompt",
      executeDelivery: "followUp",
    };
  } finally { try { publisher?.close(); } catch { /* do not mask lifecycle result */ } }
}

/**
 * Guard the one-way authority conversion with live Conversation, Episode,
 * session, and optional Orca evidence before the atomic record replacement.
 */
export async function transitionSpecEpisodeToTaskOwnership(
  sourceLocation: string,
  taskId: string,
  episodeHead: string,
  mainHead: string,
  confirmedReady: boolean,
  ctx: ExtensionContext,
  dependencies: EpisodeOwnershipTransitionDependencies = {},
): Promise<LegacyTaskOwnershipTransitionResult> {
  const git = dependencies.git ?? new CliGitAdapter();
  const filesystem = dependencies.filesystem ?? new NodeFilesystemAdapter();
  const store = dependencies.ownership ?? defaultOwnershipStore;
  const orca = dependencies.orca ?? new CliOrcaAdapter();
  const runner = dependencies.taskRunner ?? new ProcessCommandRunner();
  const resolveTransitionTarget = dependencies.transitionTargetResolver
    ?? resolveLegacyTaskOwnershipTransitionTarget;
  let publisher = dependencies.publisher;
  try {
    const repo = git.repositoryRoot(ctx.cwd);
    if (!samePath(repo, realpathSync(ctx.cwd))) throw new Error("Ownership transition must run from the repository root");
    const project = resolveNearestProjectRoot(ctx.cwd, process.env.HOME ?? "", runner);
    if (!samePath(project.root, repo) || project.kind === "linked-worktree" || git.branch(repo) !== "main") {
      throw new Error("Ownership transition must run from the canonical primary main checkout");
    }
    if ((ctx.sessionManager.getHeader().rlmDepth ?? 0) !== 0) {
      throw new Error("Ownership transition is available only from the top-level owning Conversation");
    }
    const record = store.read(repo, ctx.sessionManager.getSessionId());
    if (!record) throw new Error("Exact Episode ownership is missing before ownership transition");
    if (record.status !== "active") throw new Error(`Ownership transition requires active ownership; found ${record.status}`);
    if (record.ownerSessionId !== ctx.sessionManager.getSessionId()) {
      throw new Error("Ownership transition requires the exact owner Conversation");
    }
    if (isLegacyEpisodeOwnership(record)) {
      if (record.sourceLocation !== sourceLocation) throw new Error("Ownership transition source location does not match active ownership");
    } else if (record.taskId !== taskId) {
      throw new Error("Existing task-native ownership does not match the completed transition binding");
    }
    validateWorktreeRecord(record, git, filesystem, repo);

    if (record.engine === "orca") {
      const current = await orca.showWorktree(record.worktreeId!, record.routingEnvironmentId);
      if (current.id !== record.worktreeId || current.identity !== record.worktreeIdentity
        || !samePath(current.path, record.worktree!) || current.branch !== record.branch
        || current.head !== episodeHead || current.projectSetupId !== record.projectSetupId) {
        throw new Error("Ownership transition Orca worktree evidence no longer matches ownership and the reviewed Episode head");
      }
      const expectedHandles = new Set(record.terminalHandles ?? [record.terminalHandle!]);
      const currentHandles = new Set((await orca.listTerminals(record.worktreeId!, record.routingEnvironmentId))
        .filter((terminal) => terminal.worktreeId === record.worktreeId && terminal.connected && terminal.writable && terminal.visible)
        .map((terminal) => terminal.handle));
      if (expectedHandles.size === 0 || currentHandles.size !== expectedHandles.size
        || [...expectedHandles].some((handle) => !currentHandles.has(handle))) {
        throw new Error("Ownership transition Orca terminal evidence no longer matches the exact owned resources");
      }
    }

    publisher ??= new PrimeSessionPublisher(undefined, runtimeSessionManagerClass(ctx.sessionManager));
    const sessions = await publisher.list();
    const durableMatches = sessions.filter((session) => session.sessionId === record.episodeId);
    if (durableMatches.length !== 1) throw new Error("Ownership transition requires one unambiguous durable Episode session");
    const session = durableMatches[0];
    if (!session.sessionFile || !samePath(session.sessionFile, record.episodeSessionFile!)
      || !session.cwd || !samePath(session.cwd, record.worktree!)) {
      throw new Error("Ownership transition durable session file or CWD no longer matches ownership");
    }
    const currentRoute = sessionRuntimeRoute(session);
    if (!currentRoute) throw new Error("Ownership transition durable session has no verified current runtime route");
    if (currentRoute !== record.episodeActiveSessionId
      && sessions.some((candidate) => sessionRuntimeRoute(candidate) === record.episodeActiveSessionId)) {
      throw new Error("Ownership transition previous runtime route is still live alongside the current durable session");
    }
    if (sessionIsBusy(session)) throw new Error("Ownership transition requires the owned Episode to be idle");
    const state = await publisher.getState(currentRoute);
    assertIdleEpisodeState(state, record, currentRoute);

    const transition = dependencies.transitionOwnership ?? transitionLegacyEpisodeOwnershipToTask;
    return await transition({
      projectRoot: repo,
      sourceLocation,
      taskId,
      ownerSessionId: ctx.sessionManager.getSessionId(),
      expectedMainHead: mainHead,
      expectedEpisodeHead: episodeHead,
      expectedPreviousEpisodeActiveSessionId: record.episodeActiveSessionId!,
      verifiedCurrentEpisodeActiveSessionId: currentRoute,
      confirmedReady,
    }, {
      ...(dependencies.transitionGit ? { git: dependencies.transitionGit } : {}),
      ownership: store,
      runner,
      transitionTargetResolver: resolveTransitionTarget,
      ...(dependencies.transitionNow ? { now: dependencies.transitionNow } : {}),
    });
  } finally { try { publisher?.close(); } catch { /* do not mask transition result */ } }
}

/** Compare fixed Episode resource bindings independently of native observations. */
function samePublishedHandoffIdentity(
  before: BeadsTaskEpisodeOwnershipRecord | PublishedBacklogTaskEpisodeOwnershipRecord,
  after: BeadsTaskEpisodeOwnershipRecord | PublishedBacklogTaskEpisodeOwnershipRecord,
): boolean {
  const {
    providerRevision: _beforeProviderRevision,
    taskEvidence: _beforeTaskEvidence,
    head: _beforeHead,
    updatedAt: _beforeUpdatedAt,
    ...beforeBinding
  } = before;
  const {
    providerRevision: _afterProviderRevision,
    taskEvidence: _afterTaskEvidence,
    head: _afterHead,
    updatedAt: _afterUpdatedAt,
    ...afterBinding
  } = after;
  return JSON.stringify(beforeBinding) === JSON.stringify(afterBinding);
}

/** Public diagnostic for required published evidence only. Never retain the
 * reader exception, which may contain ticket or repository internals. */
export class ExecuteOnlyBacklogEvidenceError extends Error {
  readonly backlogEvidenceFailure: {
    category: "verification-failed";
    checkpoint: "previous" | "fetched-published";
    commit?: string;
  };
  readonly stoppedAt = "provider preparation";
  readonly executeOutcome = "not_attempted";
  readonly factualUpdate = "not_attempted";

  constructor(checkpoint: ExecuteOnlyBacklogEvidenceError["backlogEvidenceFailure"]["checkpoint"], commit: string) {
    super("Execute-only provider preparation stopped: required independent Backlog evidence could not be verified. Do not resend.");
    // Only full Git OIDs belong on the public surface, never arbitrary labels.
    const fullOid = (commit.length === 40 || commit.length === 64) && !/[^0-9a-f]/.test(commit);
    this.backlogEvidenceFailure = { category: "verification-failed", checkpoint, ...(fullOid ? { commit } : {}) };
  }
}

class BranchLocalBacklogEvidenceError extends Error {}

/** Branch-local continuation observes the two current code commits, not a
 * historical ticket revision inferred from a legacy ownership path. */
async function prepareBranchLocalBacklogHandoffEvidence(
  record: LegacyBacklogTaskEpisodeOwnershipRecord | BacklogTaskEpisodeOwnershipRecord,
  repo: string,
  integrationHead: string,
  episodeHead: string,
  dependencies: TaskEpisodeHandoffDependencies,
) {
  const verify = dependencies.verifyBacklogEvidence ?? makeBacklogGitEvidence;
  async function checkpoint(label: string, root: string, commit: string) {
    if (!/^[0-9a-f]{40}$/.test(commit)) {
      throw new BranchLocalBacklogEvidenceError(`Branch-local Backlog ${label} evidence requires an exact code commit before delivery`);
    }
    try {
      return await verify({ root, topology: "branch-local", remote: null }, commit, record.taskPath, record.taskId);
    } catch {
      throw new BranchLocalBacklogEvidenceError(`Branch-local Backlog ${label} evidence at ${commit} is missing or mismatched before delivery`);
    }
  }
  const mainTaskEvidence = await checkpoint("integration", repo, integrationHead);
  const currentTaskEvidence = await checkpoint("Episode", record.worktree!, episodeHead);
  if (mainTaskEvidence.repository.identity !== currentTaskEvidence.repository.identity) {
    throw new BranchLocalBacklogEvidenceError("Branch-local Backlog integration and Episode evidence refer to different code repositories");
  }
  return { mainTaskEvidence, currentTaskEvidence };
}

async function preparePublishedBacklogHandoffEvidence(
  record: PublishedBacklogTaskEpisodeOwnershipRecord,
  repo: string,
  runner: CommandRunner,
  dependencies: TaskEpisodeHandoffDependencies,
  episodeHead: string,
  mode?: "execute-only",
): Promise<{ record: PublishedBacklogTaskEpisodeOwnershipRecord; observation: string }> {
  const prepared = (dependencies.prepareEpisodeTaskHistory ?? prepareEpisodeTaskHistoryWorkspace)({
    primaryRoot: repo,
    targetWorktree: record.worktree!,
    runner,
  });
  if (prepared.status !== "prepared") {
    throw new Error(`Independent Backlog handoff could not prepare exact task history: ${prepared.code}: ${prepared.detail}`);
  }
  const storePath = relative(prepared.storeDir, resolve(record.worktree!, record.taskPath)).split("\\").join("/");
  const repository = { root: prepared.storeDir, topology: "independent" as const, remote: prepared.remote };
  const makeEvidence = dependencies.verifyBacklogEvidence ?? makeBacklogGitEvidence;
  const verify = async (checkpoint: "previous" | "fetched-published" | "retained-local", commit: string) => {
    try { return await makeEvidence(repository, commit, storePath, record.taskId); }
    catch (error) {
      if (mode === "execute-only" && checkpoint !== "retained-local") {
        throw new ExecuteOnlyBacklogEvidenceError(checkpoint, commit);
      }
      const label = checkpoint.replace("-", " ");
      throw new Error(`Independent Backlog ${label} evidence at ${commit} is unavailable before delivery: ${taskAdmissionError(error)}`);
    }
  };
  const previous = await verify("previous", record.providerRevision);
  if (record.taskEvidence.kind === "backlog-git") {
    const stored = record.taskEvidence;
    const storedRepository = stored.repository as typeof previous.repository;
    if (stored.commit !== previous.commit || stored.path !== previous.path
        || storedRepository.topology !== previous.repository.topology || storedRepository.identity !== previous.repository.identity) {
      if (mode === "execute-only") throw new ExecuteOnlyBacklogEvidenceError("previous", record.providerRevision);
      throw new Error("Independent Backlog previous evidence does not match the bound repository, revision or path");
    }
  }
  const evidence = prepared.publishedHead === previous.commit ? previous : await verify("fetched-published", prepared.publishedHead);
  const localEvidence = prepared.head === evidence.commit ? evidence
    : prepared.head === previous.commit ? previous : await verify("retained-local", prepared.head);
  const selectedTaskStatus = runner.run("git", ["--no-optional-locks", "--literal-pathspecs", "status", "--porcelain", "--", storePath], {
    cwd: prepared.storeDir, allowFailure: true,
  });
  const upstream = runner.run("git", ["rev-parse", "--verify", "@{upstream}"], {
    cwd: record.worktree!,
    allowFailure: true,
  });
  const advanced = parseEpisodeOwnership({
    ...record,
    providerRevision: evidence.commit,
    taskEvidence: { ...evidence },
    head: episodeHead,
    updatedAt: dependencies.now?.() ?? new Date().toISOString(),
  }) as PublishedBacklogTaskEpisodeOwnershipRecord;
  if (!samePublishedHandoffIdentity(record, advanced)) {
    throw new Error("Independent Backlog handoff evidence changed retained Episode resource identity");
  }
  return {
    record: advanced,
    observation: JSON.stringify({
      previousProviderRevision: record.providerRevision,
      publishedProviderRevision: evidence.commit,
      previousTaskEvidence: previous,
      currentTaskEvidence: evidence,
      ...(localEvidence.commit !== evidence.commit ? { localTaskEvidence: localEvidence } : {}),
      selectedTaskStatus,
      episodeCodeHead: episodeHead,
      episodeUpstream: upstream,
    }),
  };
}

/** Fresh raw facts for this live durable Episode and only explicitly linked
 * descendants. No idle/lifecycle/authorization classifier: the editable policy
 * and invoking owner judge the native facts before requesting continuation.
 * A saved descendant without a live route retains its roster fields and absent
 * state; absence is not silently promoted to an idle observation.
 */
async function observeTaskEpisodeExecuteSessions(
  record: TaskEpisodeOwnershipRecord,
  publisher: SessionPublisher,
): Promise<{ activeSessionId: string; session: SessionSummary; state: EpisodeSessionState;
  descendants: Array<{ session: SessionSummary; state?: EpisodeSessionState }> }> {
  const sessions = await publisher.list();
  const roots = sessions.filter((entry) => entry.sessionId === record.episodeId);
  if (roots.length !== 1 || !samePath(roots[0].sessionFile, record.episodeSessionFile)
      || !samePath(roots[0].cwd, record.worktree)) {
    throw new Error("Execute-only continuation could not resolve the exact durable Episode session");
  }
  const session = roots[0];
  // Inactive saved sessions can have lifecycle="live" and id=durable ID.
  // Only an explicit activeSessionId establishes a resident runtime route.
  const liveRoute = (entry: SessionSummary): string | undefined => entry.activeSessionId;
  const activeSessionId = liveRoute(session);
  if (!activeSessionId || sessions.some((entry) => entry !== session
      && (sessionRuntimeRoute(entry) === activeSessionId
        || samePath(entry.sessionFile, record.episodeSessionFile)
        || sessionRuntimeRoute(entry) === record.episodeActiveSessionId))) {
    throw new Error("Execute-only continuation has no unambiguous current route for the same durable Episode");
  }
  const state = await publisher.getState(activeSessionId);
  assertEpisodeStateIdentity(state, record, activeSessionId);
  if (!samePath(state.cwd, record.worktree)) throw new Error("Execute-only Episode state has a different worktree");
  const selected = new Set<SessionSummary>([session]);
  const nodes = [session];
  const descendants: Array<{ session: SessionSummary; state?: EpisodeSessionState }> = [];
  for (const parent of nodes) {
    for (const candidate of sessions) {
      if (selected.has(candidate)) continue;
      const idMatch = candidate.parentSessionId === parent.sessionId;
      const pathMatch = samePath(candidate.parentSessionPath, parent.sessionFile!);
      // Transient parentActiveSessionId is raw context, not a durable
      // ownership edge or a veto over agreeing durable ID/file edges.
      if (!idMatch && !pathMatch) continue;
      if ((candidate.parentSessionId !== undefined && !idMatch)
          || (candidate.parentSessionPath !== undefined && !pathMatch)
          || !candidate.sessionId || !candidate.sessionFile
          || sessions.filter((entry) => entry.sessionId === candidate.sessionId
            || samePath(entry.sessionFile, candidate.sessionFile)).length !== 1) {
        throw new Error("Execute-only continuation found ambiguous explicit descendant identity");
      }
      selected.add(candidate);
      nodes.push(candidate);
      const route = liveRoute(candidate);
      let childState: EpisodeSessionState | undefined;
      if (route) {
        if (sessions.filter((entry) => sessionRuntimeRoute(entry) === route).length !== 1) {
          throw new Error("Execute-only descendant has an ambiguous runtime route");
        }
        childState = await publisher.getState(route);
        if (childState.sessionId !== candidate.sessionId
            || !samePath(childState.sessionFile, candidate.sessionFile)
            || sessionRuntimeRoute(childState) !== route) {
          throw new Error("Execute-only descendant state has a different durable identity");
        }
      }
      descendants.push({ session: candidate, ...(childState ? { state: childState } : {}) });
    }
  }
  return { activeSessionId, session, state, descendants };
}

export interface TaskEpisodeExecuteResult {
  mode: "execute-only";
  admitted: true;
  taskId: string;
  episodeId: string;
  episodeActiveSessionId: string;
  executeDelivery: "followUp";
  observationReference: TaskHandoffObservationReference;
  delivery: ExecuteDeliveryObservation;
  factualUpdate: "completed";
}

/** ONE new execute-only continuation. Eligibility and informed authority live
 * in editable oversight guidance, not in tokens, receipts or code predicates.
 * Preparation, native admission, and the newly prepared factual write remain
 * distinct. Never reuse a historical handoff callback or resend after failure.
 */
export async function continueTaskEpisodeExecute(
  rawTaskId: string,
  focus: string,
  ctx: ExtensionContext,
  dependencies: TaskEpisodeHandoffDependencies = {},
): Promise<TaskEpisodeExecuteResult> {
  const git = dependencies.git ?? new CliGitAdapter();
  const filesystem = dependencies.filesystem ?? new NodeFilesystemAdapter();
  const store = dependencies.ownership ?? defaultOwnershipStore;
  const orca = dependencies.orca ?? new CliOrcaAdapter();
  const runner = dependencies.taskRunner ?? new ProcessCommandRunner();
  let publisher = dependencies.publisher;
  let delivery: ExecuteDeliveryObservation | undefined;
  let observationReference: TaskHandoffObservationReference | undefined;
  let factualUpdate: "not_attempted" | "failed" = "not_attempted";
  let stoppedAt = "resource preparation";
  let executeOutcome: HandoffDeliveryStage["outcome"] = "not_attempted";
  try {
    const taskId = rawTaskId.trim();
    if (!taskId || /\s/.test(taskId) || taskId.startsWith("-")) throw new Error("Execute-only continuation requires one exact canonical task ID");
    const repo = git.repositoryRoot(ctx.cwd);
    const project = resolveNearestProjectRoot(ctx.cwd, process.env.HOME ?? "", runner);
    if (!samePath(repo, realpathSync(ctx.cwd)) || !samePath(project.root, repo) || project.kind === "linked-worktree") {
      throw new Error("Execute-only continuation must address the canonical primary checkout");
    }
    const ownerSessionId = ctx.sessionManager.getSessionId();
    const record = store.read(repo, ownerSessionId);
    if (!record) throw new Error("Execute-only continuation found no exact task-native owner");
    exactAllocatableTaskRecord(record, taskId, ownerSessionId);
    if (record.status !== "active") throw new Error("Execute-only continuation requires the exact active Episode resources");
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    validateWorktreeRecord(record, git, filesystem, repo);
    if (record.engine === "orca") {
      await reservedTaskSetup(record, repo, orca);
      const worktree = await orca.showWorktree(record.worktreeId!, record.routingEnvironmentId);
      if (worktree.id !== record.worktreeId || worktree.identity !== record.worktreeIdentity
          || !samePath(worktree.path, record.worktree!) || worktree.branch !== record.branch
          || worktree.projectSetupId !== record.projectSetupId) {
        throw new Error("Execute-only continuation found a different Orca worktree identity");
      }
    }
    stoppedAt = "canonical execute loading";
    let executePrompt = canonicalWorkflowPrompt(record.worktree!, "execute", {
      executeGuidance: focus.trim(),
      location: { tag: "operator-episode-task", value: taskId },
      ownerSessionId,
    });
    if (!executePrompt) throw new Error("Episode worktree is missing .agents/skills/execute/SKILL.md");
    const episodeCode = {
      head: git.head(record.worktree!), branch: git.branch(record.worktree!),
      status: runner.run("git", ["status", "--porcelain=v1", "--untracked-files=all"], { cwd: record.worktree!, allowFailure: true }),
      upstream: runner.run("git", ["rev-parse", "--verify", "@{upstream}"], { cwd: record.worktree!, allowFailure: true }),
    };
    stoppedAt = "provider preparation";
    let providerTaskObservation: Record<string, unknown>;
    let commit: () => void;
    if (isBeadsTaskEpisodeOwnership(record)) {
      const advancement = (dependencies.advanceBeadsEvidence ?? advancePublishedBeadsTaskEpisodeEvidence)({
        projectRoot: repo, ownerSessionId, taskId,
        previousProviderRevision: record.providerRevision, previousTaskEvidence: record.taskEvidence,
        episodeHead: episodeCode.head,
      });
      if (!samePublishedHandoffIdentity(record, advancement.record)) throw new Error("Execute-only Beads preparation changed fixed resource identity");
      const { record: _target, commit: _commit, ...observations } = advancement;
      providerTaskObservation = { ...observations, episodeCode };
      commit = () => {
        const committed = advancement.commit();
        if (!samePublishedHandoffIdentity(record, committed)
            || JSON.stringify(committed) !== JSON.stringify(advancement.record)) {
          throw new Error("Execute-only Beads factual update returned unexpected observations");
        }
      };
    } else {
      let target: TaskEpisodeOwnershipRecord;
      if (isPublishedBacklogTaskEpisodeOwnership(record)) {
        const prepared = await preparePublishedBacklogHandoffEvidence(record, repo, runner, dependencies, episodeCode.head, "execute-only");
        providerTaskObservation = { ...JSON.parse(prepared.observation), episodeCode };
        target = prepared.record;
      } else {
        const evidence = await prepareBranchLocalBacklogHandoffEvidence(record, repo, git.head(repo), episodeCode.head, dependencies);
        providerTaskObservation = { ...evidence, episodeCode };
        // Keep the grandfathered shape. There are no provider revision/evidence
        // fields to invent; only its existing code observation advances.
        target = { ...record, head: episodeCode.head, updatedAt: dependencies.now?.() ?? new Date().toISOString() };
      }
      commit = () => {
        if (JSON.stringify(store.read(repo, ownerSessionId)) !== JSON.stringify(record)) {
          throw new Error("Execute-only ownership changed before the current factual update");
        }
        store.write(repo, target);
        if (JSON.stringify(store.read(repo, ownerSessionId)) !== JSON.stringify(target)) {
          throw new Error("Execute-only factual update could not be verified");
        }
      };
    }
    stoppedAt = "native session/descendant observation";
    publisher ??= new PrimeSessionPublisher();
    const { activeSessionId, ...sessionObservation } = await observeTaskEpisodeExecuteSessions(record, publisher);
    stoppedAt = "exact native evidence retention";
    observationReference = retainTaskHandoffObservation(
      ctx, record, activeSessionId, providerTaskObservation, sessionObservation, dependencies.appendEntry,
    );
    executePrompt += `\n\n<task-handoff-observation-reference>\n${JSON.stringify(observationReference)}\n</task-handoff-observation-reference>`;
    // No old route write, reopen, handoff, compaction, assignment or callback.
    // Native session facts, not a guessed name/CWD, resolve any changed route.
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    stoppedAt = "new execute admission";
    executeOutcome = "uncertain"; // Until the native request returns definite facts.
    delivery = await publisher.deliverExecute(activeSessionId, executePrompt)
      || { activeSessionId, execute: { outcome: "uncertain" } };
    if (delivery.activeSessionId !== activeSessionId || delivery.execute.outcome !== "admitted") {
      throw new EpisodeStateUncertainError("New execute admission was not proven; current observations were not advanced");
    }
    executeOutcome = "admitted";
    stoppedAt = "current factual update";
    factualUpdate = "failed"; // A throwing write can have partial effects.
    commit();
    return { mode: "execute-only", admitted: true, taskId, episodeId: record.episodeId!,
      episodeActiveSessionId: activeSessionId, executeDelivery: "followUp",
      observationReference, delivery, factualUpdate: "completed" };
  } catch (error) {
    if (error instanceof ExecuteOnlyBacklogEvidenceError) throw error;
    const observedDelivery = delivery ?? (error && typeof error === "object" && "delivery" in error ? error.delivery : undefined);
    const message = observedDelivery && factualUpdate === "failed"
      ? "New execute was admitted, but its current factual update failed or may have partial effects; preserve execution and inspect. Do not resend."
      : observedDelivery ? "New execute delivery stopped; current factual update was not attempted. Inspect; do not resend."
      : error instanceof BranchLocalBacklogEvidenceError
        ? `Execute-only ${stoppedAt} stopped: ${error.message}. Do not resend.`
        : `Execute-only ${stoppedAt} stopped; execute ${executeOutcome}. Inspect current effects before another transition. Do not resend.`;
    throw Object.assign(new Error(message, { cause: error }), {
      ...(observedDelivery ? { delivery: observedDelivery } : {}),
      ...(errorTransport(error) ? { transport: errorTransport(error) } : {}),
      ...(observationReference ? { observationReference } : {}), factualUpdate, stoppedAt,
      executeOutcome: observedDelivery ? (observedDelivery as ExecuteDeliveryObservation).execute.outcome : executeOutcome,
    });
  } finally { try { publisher?.close(); } catch { /* preserve actual admission/write result */ } }
}

export async function handoffTaskEpisode(
  rawTaskId: string,
  guidance: string,
  ctx: ExtensionContext,
  dependencies: TaskEpisodeHandoffDependencies = {},
): Promise<TaskEpisodeHandoffResult> {
  const git = dependencies.git ?? new CliGitAdapter();
  const filesystem = dependencies.filesystem ?? new NodeFilesystemAdapter();
  const store = dependencies.ownership ?? defaultOwnershipStore;
  const orca = dependencies.orca ?? new CliOrcaAdapter();
  const runner = dependencies.taskRunner ?? new ProcessCommandRunner();
  let publisher = dependencies.publisher;
  try {
    const taskId = rawTaskId.trim();
    if (!taskId || /\s/.test(taskId) || taskId.startsWith("-")) {
      throw new Error("Task-native Episode handoff requires one exact canonical task ID");
    }
    const repo = git.repositoryRoot(ctx.cwd);
    if (!samePath(repo, realpathSync(ctx.cwd))) {
      throw new Error("Task-native Episode handoff must run from the repository root");
    }
    const project = resolveNearestProjectRoot(ctx.cwd, process.env.HOME ?? "", runner);
    if (!samePath(project.root, repo) || project.kind === "linked-worktree") {
      throw new Error("Task-native Episode handoff must address the canonical primary checkout");
    }
    const ownerSessionId = ctx.sessionManager.getSessionId();
    const record = store.read(repo, ownerSessionId);
    if (!record) throw new Error(`No durable task-native Episode ownership exists for ${taskId}`);
    exactAllocatableTaskRecord(record, taskId, ownerSessionId);
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    if (record.status !== "active") {
      throw new Error(`Episode ownership is ${record.status}; inspect it before handoff`);
    }
    validateWorktreeRecord(record, git, filesystem, repo);
    const episodeCode = {
      head: git.head(record.worktree!),
      branch: git.branch(record.worktree!),
      status: runner.run("git", ["status", "--porcelain=v1", "--untracked-files=all"], { cwd: record.worktree!, allowFailure: true }),
      upstream: runner.run("git", ["rev-parse", "--verify", "@{upstream}"], { cwd: record.worktree!, allowFailure: true }),
    };

    if (isBeadsTaskEpisodeOwnership(record)) {
      publisher ??= new PrimeSessionPublisher();
      const preflight = await prepareOwnedEpisodeHandoff(
        record, guidance, repo, ctx, git, filesystem, orca, publisher, store,
        { taskId: record.taskId, requireExactCwd: true },
      );
      if (!isBeadsTaskEpisodeOwnership(preflight.record)
          || preflight.record.status !== "active"
          || preflight.record.ownerSessionId !== ownerSessionId
          || preflight.record.taskId !== taskId) {
        throw new Error("Beads task-native Episode ownership changed during idle handoff preflight");
      }
      const preparedRecord = preflight.record;
      const currentEpisodeHead = episodeCode.head;
      const advancement = (dependencies.advanceBeadsEvidence ?? advancePublishedBeadsTaskEpisodeEvidence)({
        projectRoot: repo,
        ownerSessionId,
        taskId,
        previousProviderRevision: preparedRecord.providerRevision,
        previousTaskEvidence: preparedRecord.taskEvidence,
        episodeHead: currentEpisodeHead,
      });
      if (!samePublishedHandoffIdentity(preparedRecord, advancement.record)) {
        throw new Error("Beads evidence advancement changed retained Episode resource identity");
      }
      if (advancement.record.head !== currentEpisodeHead
          || advancement.record.providerRevision !== advancement.currentProviderRevision
          || JSON.stringify(advancement.record.taskEvidence) !== JSON.stringify(advancement.currentTaskEvidence)) {
        throw new Error("Beads evidence advancement returned unexpected factual observations");
      }
      const { record: _advancedRecord, commit: _commit, ...observations } = advancement;
      const providerTaskObservation = JSON.stringify({ ...observations, episodeCode });
      let committedRecord: BeadsTaskEpisodeOwnershipRecord | undefined;
      const { activeSessionId, observationReference, delivery } = await deliverOwnedEpisodeHandoff(
        preparedRecord, guidance, repo, ctx, git, filesystem, orca, publisher, store,
        { taskId: preparedRecord.taskId, requireExactCwd: true, providerTaskObservation, appendEntry: dependencies.appendEntry },
        () => {
          const committed = advancement.commit();
          if (!samePublishedHandoffIdentity(preparedRecord, committed)
              || JSON.stringify(committed) !== JSON.stringify(advancement.record)) {
            throw new Error("Beads evidence advancement committed unexpected factual observations");
          }
          committedRecord = committed;
        },
      );
      if (!committedRecord) {
        throw new Error("Beads evidence advancement was not committed after handoff admission");
      }

      return {
        admitted: true,
        taskId: advancement.record.taskId,
        episodeId: advancement.record.episodeId!,
        episodeActiveSessionId: activeSessionId,
        handoffDelivery: "prompt",
        executeDelivery: "followUp",
        observationReference,
        ...(delivery ? { delivery } : {}),
      };
    }

    if (isPublishedBacklogTaskEpisodeOwnership(record)) {
      publisher ??= new PrimeSessionPublisher();
      const preflight = await prepareOwnedEpisodeHandoff(
        record, guidance, repo, ctx, git, filesystem, orca, publisher, store,
        { taskId: record.taskId, requireExactCwd: true },
      );
      if (!isPublishedBacklogTaskEpisodeOwnership(preflight.record)
          || preflight.record.status !== "active"
          || preflight.record.ownerSessionId !== ownerSessionId
          || preflight.record.taskId !== taskId) {
        throw new Error("Independent Backlog ownership changed during idle handoff preflight");
      }
      const preparedRecord = preflight.record;
      const prepared = await preparePublishedBacklogHandoffEvidence(
        preparedRecord, repo, runner, dependencies, git.head(preparedRecord.worktree!),
      );
      const providerTaskObservation = JSON.stringify({ ...JSON.parse(prepared.observation), episodeCode });
      let committed = false;
      const { activeSessionId, observationReference, delivery } = await deliverOwnedEpisodeHandoff(
        preparedRecord, guidance, repo, ctx, git, filesystem, orca, publisher, store,
        { taskId: preparedRecord.taskId, requireExactCwd: true, providerTaskObservation, appendEntry: dependencies.appendEntry },
        () => {
          const current = store.read(repo, ownerSessionId);
          if (!current || JSON.stringify(current) !== JSON.stringify(preparedRecord)) {
            throw new Error("Independent Backlog ownership changed before handoff evidence admission");
          }
          store.write(repo, prepared.record);
          const verified = store.read(repo, ownerSessionId);
          if (!verified || JSON.stringify(verified) !== JSON.stringify(prepared.record)) {
            throw new Error("Independent Backlog handoff could not persist current published task evidence");
          }
          committed = true;
        },
      );
      if (!committed) throw new Error("Independent Backlog handoff evidence was not committed after handoff admission");
      return {
        admitted: true,
        taskId: prepared.record.taskId,
        episodeId: prepared.record.episodeId!,
        episodeActiveSessionId: activeSessionId,
        handoffDelivery: "prompt",
        executeDelivery: "followUp",
        observationReference,
        ...(delivery ? { delivery } : {}),
      };
    }

    exactOwnedTaskRecord(record, taskId, ownerSessionId);
    const evidence = await prepareBranchLocalBacklogHandoffEvidence(record, repo, git.head(repo), episodeCode.head, dependencies);
    const providerTaskObservation = { ...evidence, episodeCode };
    publisher ??= new PrimeSessionPublisher();
    const { activeSessionId, observationReference, delivery } = await deliverOwnedEpisodeHandoff(
      record, guidance, repo, ctx, git, filesystem, orca, publisher, store,
      { taskId: record.taskId, requireExactCwd: true, providerTaskObservation: JSON.stringify(providerTaskObservation), appendEntry: dependencies.appendEntry },
    );
    return {
      admitted: true,
      taskId: record.taskId,
      episodeId: record.episodeId!,
      episodeActiveSessionId: activeSessionId,
      handoffDelivery: "prompt",
      executeDelivery: "followUp",
      observationReference,
      ...(delivery ? { delivery } : {}),
    };
  } finally { try { publisher?.close(); } catch { /* do not mask lifecycle result */ } }
}


/**
 * Prepare the provider workspace before starting the reserved Episode session.
 * Keep Beads admission results and fresh native reads in the prompt only; its
 * local HEAD and working-set observations do not prove exact-task publication.
 */
async function prepareTaskEpisodeWorkspace(
  record: TaskEpisodeOwnershipRecord,
  repo: string,
  dependencies: TaskEpisodeAllocationDependencies,
  store: EpisodeOwnershipStore,
  beadsTaskMutation?: PublishedBeadsTaskMutation,
): Promise<{ record: TaskEpisodeOwnershipRecord; providerTaskObservation?: string }> {
  provisionEpisodeProjectPolicy(repo, record.worktree!);
  if (isBeadsTaskEpisodeOwnership(record)) {
    const runner = dependencies.admissionRunner ?? new ProcessCommandRunner();
    const preparation = (dependencies.beadsTransport ?? prepareBeadsWorkspaceTransport)(record.worktree!, runner);
    if (preparation.status !== "ready") {
      throw new EpisodeStateUncertainError(`Beads Episode native transport was unavailable before session start (${preparation.code}): ${preparation.detail}`);
    }
    const currentTask = (dependencies.beadsTaskReader ?? readBeadsNativeTask)(record.worktree!, record.taskId, runner);
    return {
      record,
      providerTaskObservation: JSON.stringify({
        previousProviderRevision: record.providerRevision,
        previousTaskEvidence: record.taskEvidence,
        ...(beadsTaskMutation ? { beadsTaskMutation } : {}),
        currentProviderRevision: preparation.evidence.revision,
        preparation,
        currentTaskEvidence: currentTask.nativeView,
        currentTask,
      }),
    };
  }
  if (!isPublishedBacklogTaskEpisodeOwnership(record)) {
    const reserved = dependencies.branchLocalAdmissionEvidence;
    if (!reserved) return { record };
    try {
      const worktree = record.worktree!;
      if (reserved.commit !== record.baseRef || reserved.path !== record.taskPath
          || record.head !== record.baseRef || (dependencies.git ?? new CliGitAdapter()).head(worktree) !== record.baseRef) {
        throw new Error("reserved code base or task path changed");
      }
      const evidence = await makeBacklogGitEvidence({ root: worktree, topology: "branch-local", remote: null },
        reserved.commit, record.taskPath, record.taskId);
      if (evidence.repository.identity !== reserved.repository.identity) throw new Error("code repository changed");
      return { record, providerTaskObservation: JSON.stringify({ currentTaskEvidence: evidence }) };
    } catch {
      throw new EpisodeStateUncertainError(`Branch-local Backlog evidence at ${reserved.commit} is unavailable or mismatched before session start`);
    }
  }
  const runner = dependencies.admissionRunner ?? new ProcessCommandRunner();
  const prepared = await (dependencies.prepareEpisodeTaskHistory ?? prepareEpisodeTaskHistoryWorkspace)({
    primaryRoot: repo,
    targetWorktree: record.worktree!,
    runner,
  });
  if (prepared.status !== "prepared") {
    throw new EpisodeStateUncertainError(`Independent Backlog Episode task checkout was not prepared before session start: ${prepared.code}: ${prepared.detail}`);
  }
  const reserved = record.taskEvidence.kind === "backlog-git" ? record.taskEvidence : undefined;
  const storePath = backlogStoreRelativePath(record.worktree!, prepared.storeDir, record.taskPath);
  if (!storePath) throw new EpisodeStateUncertainError("Independent Backlog reserved task path is outside the prepared store");
  const repository = { root: prepared.storeDir, topology: "independent" as const, remote: prepared.remote };
  const verifyCommit = async (label: string, commit: string) => {
    try {
      // Legacy reservations must prove the native ID from each committed blob.
      // Do not read or re-emit their historical native snapshot.
      return reserved ? referenceCommittedBacklogTask(repository, commit, storePath)
        : await makeBacklogGitEvidence(repository, commit, storePath, record.taskId);
    } catch (error) {
      throw new EpisodeStateUncertainError(`Independent Backlog ${label} evidence at ${commit} is unavailable before session start: ${taskAdmissionError(error)}`);
    }
  };
  if (reserved) {
    const selected = await readBacklogCreationIdentity(record.worktree!, record.taskId);
    if (selected.path !== record.taskPath) throw new EpisodeStateUncertainError("Independent Backlog Episode workspace resolved a different reserved task path");
    if (reserved.commit !== record.providerRevision || reserved.path !== storePath) {
      throw new EpisodeStateUncertainError("Independent Backlog Episode workspace does not match the reserved evidence revision/path");
    }
  }
  const prior = await verifyCommit("previous", record.providerRevision);
  if (reserved) {
    const previousRepository = reserved.repository as typeof prior.repository | undefined;
    if (previousRepository?.topology !== prior.repository.topology || previousRepository?.identity !== prior.repository.identity) {
      throw new EpisodeStateUncertainError("Independent Backlog Episode workspace does not match the reserved evidence repository");
    }
  }
  const evidence = prepared.publishedHead === prior.commit ? prior : await verifyCommit("fetched published", prepared.publishedHead);
  const localEvidence = prepared.head === evidence.commit ? evidence : await verifyCommit("retained local", prepared.head);
  if (reserved) {
    const unchanged = runner.run("git", ["--literal-pathspecs", "--no-optional-locks", "status", "--porcelain", "--", storePath],
      { cwd: prepared.storeDir, allowFailure: true });
    if (unchanged.status !== 0 || unchanged.stdout !== "") {
      throw new EpisodeStateUncertainError("Independent Backlog Episode selected task differs from the committed workspace before session start");
    }
  }
  const advanced = updated(record, {
    providerRevision: evidence.commit, taskEvidence: { ...evidence },
    updatedAt: dependencies.now?.() ?? new Date().toISOString(),
  });
  store.write(repo, advanced);
  if (JSON.stringify(store.read(repo, record.ownerSessionId)) !== JSON.stringify(advanced)) {
    throw new EpisodeStateUncertainError("Independent Backlog Episode could not verify the current Git evidence before session start");
  }
  return { record: advanced, providerTaskObservation: JSON.stringify({
    previousProviderRevision: record.providerRevision, publishedProviderRevision: evidence.commit,
    previousTaskEvidence: reserved ?? prior, currentTaskEvidence: evidence,
    ...(localEvidence.commit !== evidence.commit ? { localTaskEvidence: localEvidence } : {}),
  }) };
}

async function startTaskEpisodeInOrcaWorktree(
  record: TaskEpisodeOwnershipRecord, worktree: OrcaWorktree, repo: string,
  model: { provider: string; id: string }, dependencies: TaskEpisodeAllocationDependencies, store: EpisodeOwnershipStore,
  publisher: SessionPublisher, orca: OrcaAdapter, beadsTaskMutation?: PublishedBeadsTaskMutation,
  priorSessions?: Set<string>, preexistingUnownedHandles?: Set<string>,
): Promise<TaskEpisodeResult> {
  try {
    const git = dependencies.git ?? new CliGitAdapter();
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    // Worktree creation can open a default shell. Preserve only the inventory
    // immediately after fresh creation, or handles already owned on continuation.
    if (!preexistingUnownedHandles) {
      const createdTerminals = await orca.listTerminals(worktree.id, record.routingEnvironmentId);
      if (createdTerminals.some((terminal) => !terminal.handle || terminal.worktreeId !== worktree.id
          || (terminal.worktreePath !== undefined && !samePath(terminal.worktreePath, worktree.path)))) {
        throw new EpisodeStateUncertainError("Orca terminal inventory is not bound to the exact new task Episode worktree");
      }
      if (createdTerminals.length > 0) {
        record = updated(record, { terminalHandles: [...new Set(createdTerminals.map((terminal) => terminal.handle))].sort() });
        store.write(repo, record);
      }
    }
    const preparedWorkspace = await prepareTaskEpisodeWorkspace(record, repo, dependencies, store, beadsTaskMutation);
    record = preparedWorkspace.record;
    let executePrompt = canonicalWorkflowPrompt(worktree.path, "execute", {
      location: { tag: "operator-episode-task", value: record.taskId },
      ownerSessionId: record.ownerSessionId,
    });
    if (!executePrompt) throw new Error("Episode worktree is missing .agents/skills/execute/SKILL.md");
    if (preparedWorkspace.providerTaskObservation) {
      executePrompt += providerTaskObservationBlock(preparedWorkspace.providerTaskObservation);
    }
    const before = priorSessions ?? new Set((await publisher.list()).map((session) => session.sessionId).filter((value): value is string => Boolean(value)));
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    const handle = await orca.launchTaskTerminal({ worktreeId: worktree.id, model, routingEnvironmentId: record.routingEnvironmentId });
    if (preexistingUnownedHandles?.has(handle)) {
      throw new EpisodeStateUncertainError("Orca launch returned a pre-existing unowned terminal");
    }
    const ownedHandles = record.terminalHandles ?? (record.terminalHandle ? [record.terminalHandle] : []);
    record = updated(record, { terminalHandle: handle, terminalHandles: [...new Set([...ownedHandles, handle])].sort() });
    store.write(repo, record);
    const binding = await waitForOrcaBinding({
      before,
      expectedHandle: handle, requestedProvider: model.provider,
      worktree,
      publisher,
      orca,
      routingEnvironmentId: record.routingEnvironmentId,
      wait: dependencies?.wait ?? ((ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms))),
      attempts: dependencies?.bindingAttempts ?? 240,
    });
    if (!binding.published.activeSessionId) throw new EpisodeStateUncertainError("Fresh Episode session has no active routing identity");
    record = updated(record, {
      episodeId: binding.published.sessionId,
      episodeSessionFile: binding.published.sessionFile,
      episodeActiveSessionId: binding.published.activeSessionId,
      terminalHandle: binding.terminal.handle,
    });
    store.write(repo, record);
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    await deliverInitialTaskExecute(publisher, binding.published, worktree.path, model.provider, executePrompt);
    record = updated(record, { status: "active", uncertaintyReason: undefined });
    store.write(repo, record);
    return { ...record, reused: false };
  } catch (error) {
    markUncertain(store, repo, record, error);
    throw error;
  }
}

/** Use live provider evidence from the exact bound session, not the launch request. */
async function deliverInitialTaskExecute(
  publisher: SessionPublisher, published: PublishedSession, worktree: string, requestedProvider: string, prompt: string,
): Promise<void> {
  const state = await publisher.getState(published.activeSessionId);
  if ((state.activeSessionId ?? state.id) !== published.activeSessionId || state.sessionId !== published.sessionId
      || !samePath(state.sessionFile, published.sessionFile) || !samePath(state.cwd, worktree)) {
    throw new EpisodeStateUncertainError(`Cannot verify the exact Episode session on LLM provider ${requestedProvider}; initial execute was not sent`);
  }
  if (state.model?.provider !== requestedProvider) {
    throw new EpisodeStateUncertainError(`Episode LLM provider mismatch: requested ${requestedProvider}, observed ${state.model?.provider ?? "unavailable"}; initial execute was not sent`);
  }
  await publisher.deliverExecute(published.activeSessionId, prompt);
}

export async function allocateReservedTaskEpisode(
  rawTaskId: string,
  ctx: ExtensionContext,
  dependencies: TaskEpisodeAllocationDependencies = {},
  /** Ephemeral native admission result for the one initial execute prompt. */
  beadsTaskMutation?: PublishedBeadsTaskMutation,
  continuation?: { operationId: string; sessionId?: string },
): Promise<TaskEpisodeResult> {
  const git = dependencies?.git ?? new CliGitAdapter();
  const filesystem = dependencies?.filesystem ?? new NodeFilesystemAdapter();
  const store = dependencies?.ownership ?? defaultOwnershipStore;
  const orca = dependencies?.orca ?? new CliOrcaAdapter();
  let publisher = dependencies?.publisher;
  let record: TaskEpisodeOwnershipRecord | undefined;
  let repo = "";
  try {
    if (!rawTaskId || /\s/.test(rawTaskId) || rawTaskId.startsWith("-")) {
      throw new Error("Task-native Episode allocation requires a canonical Backlog task ID");
    }
    repo = git.repositoryRoot(ctx.cwd);
    if (resolve(repo) !== resolve(realpathSync(ctx.cwd))) throw new Error("Task-native Episode allocation must run from the repository root");
    if (!ctx.sessionManager.getSessionFile()) throw new Error("Episode allocation requires a persisted owner session");
    const ownerSessionId = ctx.sessionManager.getSessionId();
    publisher ??= new PrimeSessionPublisher(undefined, runtimeSessionManagerClass(ctx.sessionManager));

    const existing = store.read(repo, ownerSessionId);
    if (!existing) throw new Error(`No durable task-native Episode reservation exists for ${rawTaskId}`);
    exactAllocatableTaskRecord(existing, rawTaskId, ownerSessionId);
    if (continuation && existing.operationId !== continuation.operationId) {
      throw new Error("Existing-operation request does not match the owned operation");
    }
    if (continuation?.sessionId && existing.episodeId && continuation.sessionId !== existing.episodeId) {
      throw new Error("Existing-operation request selects a different durable session");
    }
    const runner = dependencies.admissionRunner ?? new ProcessCommandRunner();
    const project = resolveNearestProjectRoot(ctx.cwd, process.env.HOME ?? "", runner);
    if (!samePath(project.root, repo) || project.kind === "linked-worktree") {
      throw new Error("Task-native Episode allocation must address the canonical primary checkout");
    }
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(existing));
    // An explicit existing-operation request selects launch or bind, not ordinary reuse.
    if (!continuation && existing.status === "active") {
      validateWorktreeRecord(existing, git, filesystem, repo);
      if (existing.engine === "orca") {
        const current = await orca.showWorktree(existing.worktreeId!, existing.routingEnvironmentId);
        if (current.identity !== existing.worktreeIdentity || !samePath(current.path, existing.worktree!)) {
          throw new Error("Existing Orca worktree does not match task-native Episode ownership");
        }
      }
      const session = await durableSession(existing, publisher);
      if (!samePath(session.cwd, existing.worktree!)) {
        throw new Error("Task-native Episode session is not rooted at the owned worktree");
      }
      taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(existing));
      const route = await reopenIfNeeded(existing, session, ctx, publisher, store, repo);
      return { ...route.record, reused: true };
    }
    const model = ctx.model && { provider: ctx.model.provider, id: ctx.model.id };
    if (!continuation?.sessionId && (!model?.provider || !model.id)) {
      throw new Error("Owning Conversation LLM provider/model is unavailable; initial execute was not sent");
    }
    if (continuation) {
      if (!isPublishedBacklogTaskEpisodeOwnership(existing) || existing.engine !== "orca"
          || !existing.worktreeId || !existing.worktreeIdentity || !existing.worktree
          || !existing.branch || !existing.head || !existing.projectSetupId) {
        throw new Error("Existing-operation continuation requires the allocated independent Backlog Orca worktree");
      }
      validateWorktreeBinding(existing, git, filesystem, repo);
      const worktree = await orca.showWorktree(existing.worktreeId, existing.routingEnvironmentId);
      if (worktree.id !== existing.worktreeId || worktree.identity !== existing.worktreeIdentity
          || !samePath(worktree.path, existing.worktree) || worktree.branch !== existing.branch
          || worktree.projectSetupId !== existing.projectSetupId) {
        throw new Error("Existing-operation Orca worktree does not match the exact owned resource");
      }
      const sessions = await publisher.list();
      const candidates = sessions.filter((session) => samePath(session.cwd, existing.worktree!));
      const terminals = await orca.listTerminals(existing.worktreeId, existing.routingEnvironmentId);
      if (terminals.some((terminal) => !terminal.handle || terminal.worktreeId !== existing.worktreeId
          || (terminal.worktreePath !== undefined && !samePath(terminal.worktreePath, existing.worktree!)))) {
        throw new Error("Existing-operation terminals have a different worktree identity");
      }
      if (continuation.sessionId) {
        const session = candidates.find((candidate) => candidate.sessionId === continuation.sessionId);
        const route = session?.activeSessionId ?? session?.id;
        if (!session?.sessionFile || !route || candidates.length !== 1
            || (existing.episodeId && existing.episodeId !== session.sessionId)
            || (existing.episodeSessionFile && !samePath(existing.episodeSessionFile, session.sessionFile))) {
          throw new Error(`Existing-operation session binding is unavailable or collides: ${JSON.stringify({ candidates, terminals })}`);
        }
        if (!publisher.getMessages) throw new Error("Session message observation is unavailable");
        const state = await publisher.getState(route);
        if (state.sessionId !== session.sessionId || !samePath(state.sessionFile, session.sessionFile)
            || !samePath(state.cwd, existing.worktree)) throw new Error("Existing-operation session state has a different identity");
        const messages = await publisher.getMessages(route);
        const binding = await waitForOrcaBinding({
          before: new Set(sessions.map((item) => item.sessionId).filter((id): id is string => Boolean(id) && id !== session.sessionId)),
          worktree, publisher, orca, routingEnvironmentId: existing.routingEnvironmentId,
          wait: dependencies.wait ?? ((ms) => new Promise((done) => setTimeout(done, ms))),
          attempts: dependencies.bindingAttempts ?? 240,
        });
        if (binding.published.sessionId !== session.sessionId || binding.published.activeSessionId !== route
            || !samePath(binding.published.sessionFile, session.sessionFile)) {
          throw new Error("Existing-operation session changed during binding");
        }
        if (existing.terminalHandle !== undefined && existing.terminalHandle !== binding.terminal.handle) {
          throw new Error("Existing-operation binding did not observe the originally owned primary Orca terminal");
        }
        // Inventory is not ownership evidence. First bind claims only the
        // verified primary; rebind does not expand the recorded owned set.
        const bound = updated(existing, {
          episodeId: session.sessionId, episodeSessionFile: session.sessionFile, episodeActiveSessionId: route,
          terminalHandle: binding.terminal.handle,
          terminalHandles: existing.terminalHandles ?? [binding.terminal.handle],
          status: "active", uncertaintyReason: undefined,
        });
        store.write(repo, bound);
        return { ...bound, reused: true, sessionObservation: { session, state, messages } };
      }
      if (candidates.length || existing.episodeId || existing.episodeSessionFile
          || existing.episodeActiveSessionId
          || terminals.some((terminal) => terminal.agentIdentity === "prime-agent")) {
        throw new Error(`Existing-operation launch collides with session or terminal resources: ${JSON.stringify({ ownership: existing, candidates, terminals })}`);
      }
      // The caller requests only the post-worktree operation after inspecting
      // native delivery facts under editable guidance; no admission is repeated.
      const ownedHandles = new Set(existing.terminalHandles ?? (existing.terminalHandle ? [existing.terminalHandle] : []));
      const preexistingUnownedHandles = new Set(terminals.map((terminal) => terminal.handle)
        .filter((handle) => !ownedHandles.has(handle)));
      return await startTaskEpisodeInOrcaWorktree(existing, worktree, repo, model!, dependencies, store, publisher, orca,
        undefined, new Set(sessions.map((session) => session.sessionId).filter((id): id is string => Boolean(id))),
        preexistingUnownedHandles);
    }
    if (existing.status !== "provisioning") {
      throw new EpisodeStateUncertainError(`Existing task-native Episode ownership is ${existing.status}; inspect exact resources before continuing. No assignment was replayed.`);
    }
    record = existing;
    if (taskReservationHasResourceIdentity(record)) {
      throw new EpisodeStateUncertainError("Task-native provisioning already contains resource identity; inspect exact resources instead of replaying allocation");
    }

    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    const taskLabel = safeTaskLabel(record.taskId);
    const worktreeName = `${basename(repo)}-${taskLabel}-episode-${record.operationId.slice(0, 8)}`;
    const executePromptAtRoot = canonicalWorkflowPrompt(repo, "execute", {
      location: { tag: "operator-episode-task", value: record.taskId },
      ownerSessionId: record.ownerSessionId,
    });
    if (!executePromptAtRoot) throw new Error("Project is missing .agents/skills/execute/SKILL.md");

    if (record.engine === "local") {
      const branch = `episode/${taskLabel}-${record.operationId.slice(0, 8)}`;
      const worktree = resolve(dirname(repo), worktreeName);
      if (filesystem.exists(worktree) || git.worktrees(repo).some((entry) => samePath(entry.path, worktree))) {
        throw new EpisodeStateUncertainError(`Task-native Episode worktree path already exists: ${worktree}`);
      }
      taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
      record = updated(record, { worktreeName, worktree, branch, head: record.baseRef });
      store.write(repo, record);
      git.createWorktree(repo, branch, worktree, record.baseRef);
      if (git.head(worktree) !== record.baseRef) throw new EpisodeStateUncertainError("Local task-native Episode did not start at the reserved code head");
      taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
      const preparedWorkspace = await prepareTaskEpisodeWorkspace(record, repo, dependencies, store, beadsTaskMutation);
      record = preparedWorkspace.record;
      let executePrompt = canonicalWorkflowPrompt(worktree, "execute", {
        location: { tag: "operator-episode-task", value: record.taskId },
        ownerSessionId: record.ownerSessionId,
      });
      if (!executePrompt) throw new Error("Episode worktree is missing .agents/skills/execute/SKILL.md");
      if (preparedWorkspace.providerTaskObservation) {
        executePrompt += providerTaskObservationBlock(preparedWorkspace.providerTaskObservation);
      }
      taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
      let published: PublishedSession;
      try {
        published = await publisher.createFresh({
          worktree, sessionName: `${taskLabel}-episode`, model,
          onAllocated: (identity) => {
            record = updated(record!, { episodeId: identity.sessionId, episodeSessionFile: identity.sessionFile });
            store.write(repo, record);
          },
        });
      } catch (error) {
        const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
        throw new EpisodeStateUncertainError(`Could not publish the Episode on requested LLM provider ${model!.provider}; initial execute was not sent. ${taskAdmissionError(cause)}`, { cause: error });
      }
      record = updated(record, {
        episodeId: published.sessionId,
        episodeSessionFile: published.sessionFile,
        episodeActiveSessionId: published.activeSessionId,
      });
      store.write(repo, record);
      taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
      await deliverInitialTaskExecute(publisher, published, worktree, model!.provider, executePrompt);
      record = updated(record, { status: "active", uncertaintyReason: undefined });
      store.write(repo, record);
      return { ...record, reused: false };
    }

    const setup = await reservedTaskSetup(record, repo, orca);
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    record = updated(record, { worktreeName });
    store.write(repo, record);
    const worktree = await orca.createWorktree({ setup, name: worktreeName, baseRef: record.baseRef });
    if (worktree.projectSetupId !== setup.id || worktree.head !== record.baseRef) {
      throw new EpisodeStateUncertainError("Orca worktree binding does not match the reserved setup and status commit");
    }
    record = updated(record, {
      worktreeId: worktree.id,
      worktreeIdentity: worktree.identity,
      worktree: worktree.path,
      branch: worktree.branch,
      head: worktree.head,
    });
    store.write(repo, record);
    taskIntegrationBranch(git, repo, effectiveTaskEpisodeIntegrationBranch(record));
    const allocatedRecord = record;
    record = undefined; // The post-worktree operation preserves its own latest identity on failure.
    return await startTaskEpisodeInOrcaWorktree(allocatedRecord, worktree, repo, model!, dependencies, store, publisher, orca, beadsTaskMutation);
  } catch (error) {
    if (record && repo) markUncertain(store, repo, record, error);
    throw error;
  } finally {
    try { publisher?.close(); } catch { /* do not mask lifecycle result */ }
  }
}

function taskAdmissionError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").trim().slice(0, 1000) || "unknown failure";
}

function exactAdmissionTask(
  selection: BacklogTaskSelection | null,
  taskId: string,
  projectRoot: string,
  taskPath: string,
): BacklogTaskSelection {
  if (!selection || selection.taskId !== taskId) throw new Error(`Backlog task ${taskId} could not be re-resolved exactly`);
  if (!samePath(selection.projectRoot, projectRoot) || selection.taskPathRelative !== taskPath) {
    throw new Error(`Backlog task ${taskId} changed project or path during Episode admission`);
  }
  return selection;
}

type PublishedBacklogTaskHistoryMutation = Extract<EpisodeTaskHistoryMutation, { status: "published" }>;

class BacklogTaskHistoryPublicationError extends Error {
  readonly publication: EpisodeTaskHistoryMutation;
  constructor(action: string, publication: EpisodeTaskHistoryMutation) {
    super(`${action} did not return published task-history evidence: ${JSON.stringify(publication)}`);
    this.name = "BacklogTaskHistoryPublicationError";
    this.publication = publication;
  }
}

type LocalBacklogStatusCommit = {
  selection: BacklogCreationIdentity;
  commit: string;
  localTaskEvidence: BacklogGitEvidence;
  taskHistory?: undefined;
};

export type ConversationTaskStatusCommitResult =
  | LocalBacklogStatusCommit
  | { selection: BacklogCreationIdentity; commit: string; taskHistory: PublishedBacklogTaskHistoryMutation }
  | BeadsTaskMutationPublication;

interface ConversationTaskStatusOptions {
  taskId: string;
  projectRoot: string;
  taskPath: string;
  status: "In Progress" | "In Planning" | "Blocked";
  message: string;
  note?: string;
  runner: CommandRunner;
  git: TaskEpisodeAdmissionGit;
  resolveTask: (cwd: string, taskId: string) => BacklogTaskSelection | null;
  expectedProvider?: "backlog" | "beads";
  publishTaskHistory?: typeof publishTaskHistoryMutation;
}

export function commitConversationTaskStatus(options: ConversationTaskStatusOptions & { expectedProvider: "beads" }): ConversationTaskStatusCommitResult;
export function commitConversationTaskStatus(options: ConversationTaskStatusOptions): ConversationTaskStatusCommitResult | Promise<ConversationTaskStatusCommitResult>;
export function commitConversationTaskStatus(options: ConversationTaskStatusOptions): ConversationTaskStatusCommitResult | Promise<ConversationTaskStatusCommitResult> {
  const provider = detectTaskProvider(options.projectRoot, options.runner);
  if (options.expectedProvider
      && (provider.kind !== "selected" || provider.evidence.provider !== options.expectedProvider)) {
    throw new Error(`Task provider changed before ${options.status} publication; expected ${options.expectedProvider}`);
  }
  if (provider.kind === "selected" && provider.evidence.provider === "beads") {
    return mutateAndPublishBeadsTaskStatus({
      projectRoot: options.projectRoot,
      taskId: options.taskId,
      status: options.status,
      ...(options.note ? { note: options.note } : {}),
      runner: options.runner,
    });
  }

  const trackedTask = options.runner.run(
    "git", ["--literal-pathspecs", "ls-files", "--error-unmatch", "--", options.taskPath],
    { cwd: options.projectRoot, allowFailure: true },
  );
  if (trackedTask.status !== 0 && trackedTask.status !== 1) {
    throw new Error(`Backlog task-path topology proof failed: ${trackedTask.stderr.trim() || trackedTask.stdout.trim() || `exit ${trackedTask.status}`}`);
  }
  let independentTaskHistory = false;
  if (provider.kind === "selected" && provider.evidence.provider === "backlog") {
    try {
      const nestedGit = lstatSync(join(provider.evidence.storeDir, ".git"));
      independentTaskHistory = nestedGit.isDirectory() && !nestedGit.isSymbolicLink();
    } catch { /* ordinary/root/custom Backlog stores remain grandfathered */ }
  }
  if (independentTaskHistory && trackedTask.status === 0) {
    throw new Error("Independent Backlog task history cannot also be tracked in the code DAG");
  }
  if (!independentTaskHistory && trackedTask.status === 1) {
    throw new Error("Untracked non-independent Backlog task history requires the reviewed migration/cutover before lifecycle mutation");
  }
  if (trackedTask.status === 1 && independentTaskHistory) {
    return publishIndependentBacklogStatus(options);
  }

  if (provider.kind !== "selected" || provider.evidence.provider !== "backlog"
      || !samePath(provider.projectRoot, options.projectRoot)) {
    throw new Error("Branch-local Backlog status mutation requires the exact selected project");
  }
  return commitBranchLocalBacklogStatus(options);
}

async function readBranchLocalStatusIdentity(projectRoot: string, taskId: string, runner: CommandRunner): Promise<BacklogCreationIdentity> {
  if (runner instanceof ProcessCommandRunner) return readBacklogCreationIdentity(projectRoot, taskId);
  const result = runner.run("backlog", ["task", "view", "--json", "--", taskId], { cwd: projectRoot, allowFailure: true });
  if (result.status !== 0) throw new Error(`Native Backlog identity read failed for ${taskId}`);
  return projectBacklogCreationIdentity((async function* () { yield Buffer.from(result.stdout); })());
}

async function readExactBranchLocalStatus(options: ConversationTaskStatusOptions): Promise<BacklogCreationIdentity> {
  const { projectRoot, taskId, taskPath, runner } = options;
  const selection = await readBranchLocalStatusIdentity(projectRoot, taskId, runner);
  if (selection.id !== taskId || selection.path !== taskPath) {
    throw new Error(`Backlog task ${taskId} changed canonical ID or path during status mutation`);
  }
  return selection;
}

async function commitBranchLocalBacklogStatus(options: ConversationTaskStatusOptions): Promise<LocalBacklogStatusCommit> {
  const { projectRoot, taskPath, taskId, status, note, git, runner } = options;
  const args = ["task", "edit", "--status", status, ...(note ? ["--append-notes", note] : []), "--plain", "--", taskId];
  await readExactBranchLocalStatus(options);
  const editStatus = await editBacklogForCreation(projectRoot, args, runner);
  if (editStatus !== 0) throw new Error(`Native Backlog status edit ${editStatus === null ? "was interrupted" : `failed (exit ${editStatus})`}`);
  const selection = await readExactBranchLocalStatus(options);
  if (selection.status !== status) throw new Error(`Backlog task ${taskId} did not reach ${status}`);
  const commit = git.commitOnlyPath(projectRoot, taskPath, options.message);
  const paths = git.commitPaths(projectRoot, commit);
  if (paths.length !== 1 || paths[0] !== taskPath) {
    throw new Error(`Task-native Episode status commit ${commit} contains paths other than ${taskPath}`);
  }
  try {
    const localTaskEvidence = await makeBacklogGitEvidence({ root: projectRoot, topology: "branch-local", remote: null }, commit, taskPath, taskId);
    return { selection, commit, localTaskEvidence };
  } catch {
    throw new Error(`Branch-local Backlog status committed at ${commit}, but exact ticket evidence is unavailable`);
  }
}

async function publishIndependentBacklogStatus(options: ConversationTaskStatusOptions): Promise<ConversationTaskStatusCommitResult> {
  const codeHead = options.git.head(options.projectRoot);
  const publication = await (options.publishTaskHistory ?? publishTaskHistoryMutation)({
    primaryRoot: options.projectRoot,
    targetWorktree: options.projectRoot,
    taskId: options.taskId,
    taskPath: options.taskPath,
    edits: [
      { option: "--status", value: options.status },
      ...(options.note ? [{ option: "--append-notes", value: options.note }] : []),
    ],
    commitMessage: options.message,
    runner: options.runner,
  });
  if (publication.status !== "published") {
    throw new BacklogTaskHistoryPublicationError(`Independent Backlog ${options.status} publication`, publication);
  }
  const selection = await readBacklogCreationIdentity(options.projectRoot, options.taskId);
  if (selection.status !== options.status || selection.path !== options.taskPath || selection.path !== publication.taskPath) {
    throw new Error(`Independent Backlog task ${options.taskId} did not preserve exact ${options.status} task identity`);
  }
  return { selection, commit: codeHead, taskHistory: publication };
}

function bestEffortTaskPush(git: TaskEpisodeAdmissionGit, projectRoot: string): string | undefined {
  try { git.push(projectRoot); return undefined; }
  catch (error) { return taskAdmissionError(error); }
}

/** Observe the configured upstream after the existing push; neither a local
 * tracking ref nor exit-zero push proves this exact remote checkpoint. */
function observeBranchLocalStatusPublication(
  root: string, branch: string, evidence: BacklogGitEvidence, runner: CommandRunner,
): BacklogGitEvidence | undefined {
  const run = (args: string[]) => runner.run("git", args, { cwd: root, allowFailure: true });
  try {
    const remote = run(["config", "--get-all", `branch.${branch}.remote`]);
    const upstream = run(["config", "--get-all", `branch.${branch}.merge`]);
    const name = remote.stdout.trim(), ref = upstream.stdout.trim();
    if (remote.status !== 0 || upstream.status !== 0 || !name || name === "." || /[\r\n]/.test(name)
        || !ref.startsWith("refs/heads/") || /[\r\n]/.test(ref)) return;
    const result = run(["ls-remote", "--refs", "--", name, ref]);
    if (result.status === 0 && result.stdout.trim() === `${evidence.commit}\t${ref}`) return evidence;
  } catch { /* An unobserved publication is not an admission failure. */ }
}

function expectedArchivedTaskPath(taskPath: string): string {
  const activeDirectory = dirname(taskPath);
  if (basename(activeDirectory) !== "tasks") {
    throw new Error("Task abandonment must archive the canonical Backlog active-task path");
  }
  return join(dirname(activeDirectory), "archive", "tasks", basename(taskPath));
}

function verifyTaskCleanupResources(
  snapshot: TaskEpisodeCleanupSnapshot,
  record: TaskEpisodeOwnershipRecord,
  episodeHead: string,
): void {
  if (record.branch === effectiveTaskEpisodeIntegrationBranch(record)) {
    throw new Error("Task Episode cleanup refuses to delete the integration branch as an Episode resource");
  }
  if (snapshot.runtime && !samePath(snapshot.runtime.cwd, record.worktree!)) {
    throw new Error("Task Episode cleanup runtime is no longer exact");
  }
  if (snapshot.runtime && !snapshot.runtime.idle) {
    throw new Error("The Episode has not completed its work: cleanup requires the exact idle runtime and descendants");
  }
  if (snapshot.worktree && (!samePath(snapshot.worktree.path, record.worktree!)
    || snapshot.worktree.branch !== record.branch
    || snapshot.worktree.head !== episodeHead
    || !snapshot.worktree.clean)) {
    throw new Error("Task Episode cleanup worktree is dirty or no longer exact");
  }
  if (snapshot.branch && (snapshot.branch.name !== record.branch || snapshot.branch.head !== episodeHead)) {
    throw new Error("Task Episode cleanup branch is no longer exact");
  }
  if (snapshot.upstream && snapshot.upstream.head !== episodeHead) {
    throw new Error("Task Episode cleanup upstream branch is no longer exact");
  }
}

function backlogStoreRelativePath(projectRoot: string, storeDir: string, taskPath: string): string | undefined {
  const prefix = relative(projectRoot, storeDir).split("\\").join("/");
  if (!prefix || !taskPath.startsWith(`${prefix}/`)) return undefined;
  return taskPath.slice(prefix.length + 1);
}

async function observePreviousBacklogCheckpoint(
  record: PublishedBacklogTaskEpisodeOwnershipRecord,
  repository: SelectedBacklogRepository | undefined,
  path: string | undefined,
) {
  const unavailable = { availability: "unavailable" } as const;
  if (!repository || !path) return unavailable;
  const stored = record.taskEvidence;
  let expected: BacklogGitEvidence["repository"] | undefined;
  if (stored.kind === "backlog-git") {
    expected = stored.repository as BacklogGitEvidence["repository"] | undefined;
    if (stored.commit !== record.providerRevision || stored.path !== path || expected?.topology !== "independent") {
      return unavailable;
    }
  } else {
    // A legacy view binds the task and literal active path, not the committed bytes.
    const task = stored.task as Record<string, unknown> | undefined;
    if (task?.id !== record.taskId || task.path !== record.taskPath
        || typeof task.status !== "string" || !task.status.trim()) return unavailable;
  }
  const observation = await observeCommittedBacklogTask(repository, record.providerRevision, path, record.taskId, expected);
  // An absent historical blob is a gap in checkpoint evidence, not a cleanup gate.
  return observation.availability === "available" ? observation : unavailable;
}

async function observeTaskEpisodeTerminalState(
  projectRoot: string,
  record: TaskEpisodeOwnershipRecord,
  episodeHead: string,
  outcome: TaskEpisodeCleanupOutcome,
  runner: CommandRunner,
  dependencies: TaskEpisodeCleanupDependencies,
): Promise<Record<string, unknown>> {
  const run = (args: string[]) => runner.run("git", args, { cwd: projectRoot, allowFailure: true });
  const branch = run(["branch", "--show-current"]);
  const upstreamRemote = run(["config", "--get", `branch.${branch.stdout.trim()}.remote`]);
  const upstreamRef = run(["config", "--get", `branch.${branch.stdout.trim()}.merge`]);
  const code = {
    head: run(["rev-parse", "HEAD"]), branch, upstreamRemote, upstreamRef,
    ...(upstreamRemote.status === 0 && upstreamRef.status === 0 && upstreamRemote.stdout.trim() && upstreamRef.stdout.trim()
      ? { publication: run(["ls-remote", "--refs", "--", upstreamRemote.stdout.trim(), upstreamRef.stdout.trim()]) } : {}),
    workingTree: run(["--no-optional-locks", "status", "--porcelain=v1", "--untracked-files=all"]),
    upstream: run(["rev-parse", "@{upstream}"]),
    baseToEpisode: run(["merge-base", "--is-ancestor", record.baseRef, episodeHead]),
    episodeToCurrent: run(["merge-base", "--is-ancestor", episodeHead, "HEAD"]),
  };
  const prior = { previousProviderRevision: record.providerRevision, previousTaskEvidence: record.taskEvidence };
  if (isBeadsTaskEpisodeOwnership(record)) {
    const preparation = (dependencies.beadsTransport ?? prepareBeadsWorkspaceTransport)(projectRoot, runner);
    const task = (dependencies.beadsTaskReader ?? readBeadsNativeTask)(projectRoot, record.taskId, runner);
    if (task.taskId !== record.taskId || task.nativeView.id !== record.taskId || !samePath(task.projectRoot, projectRoot)) {
      throw new Error("Task Episode cleanup native Beads read targets a different task or repository");
    }
    return { ...prior, code, preparation, currentTask: task.nativeView };
  }
  const independent = isPublishedBacklogTaskEpisodeOwnership(record);
  const history = independent
    ? (dependencies.observeTaskHistory ?? observePrimaryTaskHistory)({ primaryRoot: projectRoot, taskId: record.taskId, runner })
    : undefined;
  const repository: SelectedBacklogRepository | undefined = independent
    ? history?.status !== "blocked" && typeof history?.storeDir === "string" && typeof history.remote === "string"
      ? { root: history.storeDir, topology: "independent", remote: history.remote }
      : undefined
    : { root: projectRoot, topology: "branch-local", remote: null };
  const observedHead = independent ? history?.head : code.head;
  const commit = observedHead && typeof observedHead === "object" && "status" in observedHead
    && observedHead.status === 0 && "stdout" in observedHead && typeof observedHead.stdout === "string"
    ? observedHead.stdout.trim() : undefined;
  const previous = record.taskEvidence;
  const expectedRepository = previous && typeof previous === "object" && "kind" in previous && previous.kind === "backlog-git"
    ? (previous as BacklogGitEvidence).repository : undefined;
  const observePath = async (taskPath: string) => {
    if (!repository || !commit) return { availability: "unavailable" };
    const path = repository.topology === "independent"
      ? backlogStoreRelativePath(projectRoot, repository.root, taskPath) : taskPath;
    if (!path) return { availability: "unavailable" };
    return observeCommittedBacklogTask(repository, commit, path, record.taskId, expectedRepository);
  };
  const checkpoint = independent ? {
    previousTaskEvidence: await observePreviousBacklogCheckpoint(record, repository,
      repository && backlogStoreRelativePath(projectRoot, repository.root, record.taskPath)),
  } : {};
  const active = await observePath(record.taskPath);
  if (outcome === "abandoned") {
    const archivePath = expectedArchivedTaskPath(record.taskPath);
    return { previousProviderRevision: record.providerRevision, ...checkpoint, code, history, archivePath,
      active, archived: await observePath(archivePath) };
  }
  return { previousProviderRevision: record.providerRevision, ...checkpoint, code, history, active };
}

export async function finalizeTaskEpisodeCleanup(
  rawTaskId: string,
  rawEpisodeHead: string,
  outcome: TaskEpisodeCleanupOutcome,
  ctx: ExtensionContext,
  dependencies: TaskEpisodeCleanupDependencies,
): Promise<TaskEpisodeCleanupResult> {
  const taskId = rawTaskId.trim();
  const episodeHead = rawEpisodeHead.trim();
  if (!taskId || /\s/.test(taskId) || taskId.startsWith("-")) {
    throw new Error("Task Episode cleanup requires one exact canonical provider-native task ID");
  }
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(episodeHead)) {
    throw new Error("Task Episode cleanup requires the exact pushed Episode head");
  }
  if (outcome !== "merged" && outcome !== "abandoned") {
    throw new Error("Task Episode cleanup requires the exact terminal outcome");
  }
  if (!ctx.sessionManager.getSessionFile()) {
    throw new Error("Task Episode cleanup requires a persisted owner session");
  }
  const git = dependencies.cleanupGit ?? new CliTaskEpisodeCleanupGit();
  const store = dependencies.ownership ?? { read: readEpisodeOwnership, removeTask: removeTaskEpisodeOwnership };
  const runner = dependencies.taskRunner ?? new ProcessCommandRunner();
  const projectRoot = git.repositoryRoot(ctx.cwd);
  const record = store.read(projectRoot, ctx.sessionManager.getSessionId());
  if (!record) throw new Error(`No durable task-native Episode ownership exists for ${taskId}`);
  exactOwnedTaskCleanupRecord(record, taskId, ctx.sessionManager.getSessionId());
  const disposition = dependencies.upstreamDisposition ?? "delete";
  if (!["delete", "retain", "verify-absent"].includes(disposition)) {
    throw new Error("Task Episode cleanup requires an exact upstream disposition");
  }
  if (disposition !== "delete" && (outcome !== "merged" || !record.episodeId)) {
    throw new Error("Explicit upstream recovery is only supported for a bound merged Episode");
  }
  taskIntegrationBranch(git, projectRoot, effectiveTaskEpisodeIntegrationBranch(record));
  const inspect = async (): Promise<TaskEpisodeCleanupSnapshot> => {
    taskIntegrationBranch(git, projectRoot, effectiveTaskEpisodeIntegrationBranch(record));
    const snapshot = await dependencies.cleanup.inspect(record);
    taskIntegrationBranch(git, projectRoot, effectiveTaskEpisodeIntegrationBranch(record));
    verifyTaskCleanupResources(snapshot, record, episodeHead);
    return snapshot;
  };
  let snapshot = await inspect();
  const providerTaskObservation = await observeTaskEpisodeTerminalState(
    projectRoot, record, episodeHead, outcome, runner, dependencies,
  );

  providerTaskObservation.resources = snapshot;
  let stage = "upstream-disposition-verification";
  const verifyDisposition = (current: TaskEpisodeCleanupSnapshot): void => {
    if (disposition === "retain" && !current.upstream) {
      throw new Error("Task Episode cleanup requires the retained upstream at the exact expected Episode head");
    }
    if (disposition === "verify-absent" && current.upstream) {
      throw new Error("Task Episode cleanup requires verified separate upstream removal; ref is still present");
    }
  };
  try {
    verifyDisposition(snapshot);
    stage = "task-history-inspection";
    // Inspect before any destructive action. Native cleanup inspects again at
    // removal; these available checks are not an atomic preflight or rollback.
    const historyInput = isPublishedBacklogTaskEpisodeOwnership(record) && snapshot.worktree
      ? { primaryRoot: projectRoot, targetWorktree: record.worktree!, runner } : undefined;
    if (historyInput) {
      const inspected = (dependencies.inspectTaskHistory ?? inspectEpisodeTaskHistoryStore)(historyInput);
      if (inspected.status === "refused") {
        throw new Error(`Task Episode cleanup refuses nested task history before parent-resource removal: ${inspected.code}: ${inspected.detail}`);
      }
    }
    // This is the requested upstream action, not a probe. A refused deletion
    // must not first cost the task clone or the exact idle runtime/saved records.
    if (snapshot.upstream && disposition === "delete") {
      stage = "upstream-removal";
      await dependencies.cleanup.removeUpstream(record, disposition);
      snapshot = await inspect();
      if (snapshot.upstream) {
        throw new Error("Task Episode cleanup upstream removal was not verified exactly");
      }
    }
    if (historyInput) {
      stage = "task-history-removal";
      snapshot = await inspect();
      verifyDisposition(snapshot);
      if (disposition === "delete" && snapshot.upstream) {
        throw new Error("Task Episode cleanup requires upstream absence before nested task-history removal");
      }
      const cleaned = (dependencies.cleanupTaskHistory ?? cleanupEpisodeTaskHistoryStore)(historyInput);
      if (cleaned.status === "refused") {
        throw new Error(`Task Episode cleanup could not remove proven nested task history before parent-resource removal: ${cleaned.code}: ${cleaned.detail}`);
      }
      snapshot = await inspect();
    }
    if (snapshot.runtime) {
      stage = "runtime-removal";
      await dependencies.cleanup.removeRuntime(record, disposition);
      snapshot = await inspect();
      if (snapshot.runtime) throw new Error("Task Episode cleanup runtime removal was not verified exactly");
    }
    if (snapshot.worktree) {
      stage = "worktree-removal";
      await dependencies.cleanup.removeWorktree(record, disposition);
      snapshot = await inspect();
      if (snapshot.runtime || snapshot.worktree) {
        throw new Error("Task Episode cleanup worktree removal was not verified exactly");
      }
    }
    if (snapshot.branch) {
      stage = "branch-removal";
      await dependencies.cleanup.removeBranch(record, disposition);
      snapshot = await inspect();
    }
    stage = "final-resource-verification";
    verifyDisposition(snapshot);
    if (snapshot.runtime || snapshot.worktree || snapshot.branch || (disposition !== "retain" && snapshot.upstream)) {
      throw new Error("Task Episode cleanup did not verify every requested resource disposition");
    }
    providerTaskObservation.resources = snapshot;
    stage = "ownership-removal";
    store.removeTask(projectRoot, record);
    return { verified: true, outcome, taskId, episodeHead, resourcesRemoved: !snapshot.upstream, ownershipRemoved: true,
      branchDispositions: { local: "absent", upstream: snapshot.upstream ? "retained" : "absent" }, providerTaskObservation };
  } catch (error) {
    // A failed mutation may already have removed resources. Never present the
    // initial snapshot as current, or let a failed readback hide the refusal.
    const failure: Record<string, unknown> = { stage, lastVerifiedResources: snapshot };
    delete providerTaskObservation.resources;
    try {
      // Observe without applying terminal-resource checks: changed/busy facts
      // are useful diagnostics, not permission to continue cleanup.
      const current = await dependencies.cleanup.inspect(record);
      providerTaskObservation.resources = current;
      failure.resources = { availability: "observed", snapshot: current };
    } catch (inspectionError) {
      failure.resources = { availability: "unavailable", error: taskAdmissionError(inspectionError) };
    }
    if (isPublishedBacklogTaskEpisodeOwnership(record)) {
      try {
        failure.taskHistory = (dependencies.inspectTaskHistory ?? inspectEpisodeTaskHistoryStore)({
          primaryRoot: projectRoot, targetWorktree: record.worktree!, runner,
        });
      } catch (inspectionError) {
        failure.taskHistory = { availability: "unavailable", error: taskAdmissionError(inspectionError) };
      }
    }
    providerTaskObservation.cleanupFailure = failure;
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { providerTaskObservation });
  }
}

type BeadsProviderTaskResolution = Extract<ProviderTaskResolution, { provider: "beads" }>;
type PublishedBeadsTaskMutation = Extract<BeadsTaskMutationPublication, { status: "pushed" }>;

class BeadsPublicationEvidenceError extends Error {
  readonly publication: BeadsTaskMutationPublication;
  constructor(action: string, publication: BeadsTaskMutationPublication) {
    super(`${action} did not return a successful native push result: ${JSON.stringify(publication)}`);
    this.name = "BeadsPublicationEvidenceError";
    this.publication = publication;
  }
}

function exactBeadsAdmissionTask(
  selection: ProviderTaskResolution | null,
  taskId: string,
  projectRoot: string,
): BeadsProviderTaskResolution {
  if (!selection || selection.provider !== "beads" || selection.taskId !== taskId) {
    throw new Error(`Beads task ${taskId} could not be resolved to the exact requested canonical ID`);
  }
  if (!samePath(selection.projectRoot, projectRoot)) {
    throw new Error(`Beads task ${taskId} changed project during Episode admission`);
  }
  return selection;
}

function requirePublishedBeadsTaskMutation(
  result: ConversationTaskStatusCommitResult,
  action: string,
  taskId: string,
  projectRoot: string,
): PublishedBeadsTaskMutation {
  if (!("status" in result) || result.status !== "pushed") {
    if ("status" in result) throw new BeadsPublicationEvidenceError(action, result);
    throw new Error(`${action} returned Backlog status-commit evidence in a Beads repository`);
  }
  const evidence = result.evidence;
  const task = evidence.taskAfterPush;
  const raw = task.nativeView;
  if (evidence.provider !== "beads" || evidence.taskId !== taskId
      || !samePath(evidence.projectRoot, projectRoot)
      || task.taskId !== taskId || !raw || typeof raw !== "object" || Array.isArray(raw)
      || raw.id !== taskId) {
    throw new Error(`${action} returned mismatched Beads task identity: ${JSON.stringify(result)}`);
  }
  return result;
}

function exactBeadsResourceIdentity(
  stored: BeadsTaskEpisodeOwnershipRecord,
  allocated: TaskEpisodeResult,
): void {
  for (const key of [
    "engine", "projectSetupId", "routingEnvironmentId", "worktreeName", "worktreeId",
    "worktreeIdentity", "worktree", "branch", "head", "episodeId", "episodeSessionFile",
    "episodeActiveSessionId", "terminalHandle",
  ] as const) {
    if (stored[key] !== allocated[key]) {
      throw new Error(`Beads task Episode allocation returned mismatched ${key} identity`);
    }
  }
}

async function createBeadsTaskEpisode(
  rawTaskId: string,
  ctx: ExtensionContext,
  dependencies: TaskEpisodeCreationDependencies,
  options: TaskEpisodeAdmissionOptions,
  runner: CommandRunner,
): Promise<TaskEpisodeCreationResult> {
  const git = dependencies.admissionGit ?? new CliTaskEpisodeAdmissionGit();
  const store = dependencies.ownership ?? defaultOwnershipStore;
  const resolveProvider = dependencies.providerTaskResolver ?? resolveSynchronizedProviderTask;
  const commitStatus = dependencies.commitTaskStatus ?? commitConversationTaskStatus;
  const reserve = dependencies.reserveBeadsTaskOwnership ?? reservePublishedBeadsTaskEpisodeOwnership;
  const allocate = dependencies.allocateTaskEpisode ?? allocateReservedTaskEpisode;
  const now = dependencies.now ?? (() => new Date().toISOString());
  const ownerSessionId = ctx.sessionManager.getSessionId();
  const taskId = rawTaskId.trim();
  let projectRoot = "";
  let codeHead = "";
  let integrationBranch = "";
  let inProgressPublication: PublishedBeadsTaskMutation | undefined;

  try {
    if (!taskId || taskId !== rawTaskId || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(taskId)) {
      throw new Error("Beads task Episode creation requires an exact canonical task ID");
    }
    projectRoot = git.repositoryRoot(ctx.cwd);
    if (!samePath(projectRoot, realpathSync(ctx.cwd))) {
      throw new Error("Beads task Episode creation must run from the repository root");
    }
    const project = resolveNearestProjectRoot(ctx.cwd, process.env.HOME ?? "", runner);
    if (!samePath(project.root, projectRoot)) {
      throw new Error("Beads task Episode creation resolved a different project root");
    }
    integrationBranch = taskIntegrationBranch(git, projectRoot);
    if (!ctx.sessionManager.getSessionFile()) throw new Error("Episode creation requires a persisted owner session");
    if (options.engine === "orca" && !options.projectSetupId) {
      throw new Error("Task-native Orca admission requires an exact project setup");
    }
    if (options.engine === "local" && (options.projectSetupId || options.routingEnvironmentId)) {
      throw new Error("Task-native local admission cannot carry Orca placement identity");
    }

    codeHead = git.head(projectRoot);
    exactBeadsAdmissionTask(
      resolveProvider(projectRoot, taskId, runner), taskId, projectRoot,
    );
    const existing = store.read(projectRoot, ownerSessionId);
    if (existing && existing.status !== "inactive") {
      const identity = isTaskEpisodeOwnership(existing) ? existing.taskId : existing.sourceLocation;
      throw new Error(`Non-terminal Episode ownership already exists for ${identity}; inspect it instead of creating another Episode`);
    }

    const admission = await withStreamedEpisodeAdmissionLock(projectRoot, () => {
      exactBeadsAdmissionTask(
        resolveProvider(projectRoot, taskId, runner), taskId, projectRoot,
      );
      const lockedExisting = store.read(projectRoot, ownerSessionId);
      if (lockedExisting && lockedExisting.status !== "inactive") {
        const identity = isTaskEpisodeOwnership(lockedExisting) ? lockedExisting.taskId : lockedExisting.sourceLocation;
        throw new Error(`Non-terminal Episode ownership already exists for ${identity}; inspect it instead of creating another Episode`);
      }

      taskIntegrationBranch(git, projectRoot, integrationBranch);
      inProgressPublication = requirePublishedBeadsTaskMutation(
        commitStatus({
          taskId,
          projectRoot,
          taskPath: "",
          status: "In Progress",
          message: `chore: admit ${taskId} episode`,
          runner,
          git,
          resolveTask: () => null,
          expectedProvider: "beads",
        }),
        "Beads In Progress admission publication", taskId, projectRoot,
      );
      const reservation = reserve({
        projectRoot,
        publication: inProgressPublication,
        ownerSessionId,
        engine: options.engine,
        baseRef: codeHead,
        integrationBranch,
        ...(options.projectSetupId ? { projectSetupId: options.projectSetupId } : {}),
        ...(options.routingEnvironmentId ? { routingEnvironmentId: options.routingEnvironmentId } : {}),
        ...(dependencies.reservationOperationId ? { operationId: dependencies.reservationOperationId } : {}),
      }, {
        ownership: store,
        now,
      });
      if (reservation.provider !== "beads" || reservation.taskId !== taskId
          || reservation.integrationBranch !== integrationBranch
          || reservation.baseRef !== codeHead
          || reservation.providerRevision !== inProgressPublication.evidence.submittedRevision
          || JSON.stringify(reservation.taskEvidence) !== JSON.stringify(inProgressPublication.evidence.taskAfterPush.nativeView)) {
        throw new Error("Beads task Episode reservation did not bind the exact task observation and code base");
      }
      return reservation;
    });

    const result = await allocate(taskId, ctx, dependencies, inProgressPublication);
    const stored = store.read(projectRoot, ownerSessionId);
    if (!stored) throw new Error("Beads task Episode allocation returned without durable ownership");
    const active = parseEpisodeOwnership(stored, "Beads task Episode admission result");
    exactAllocatableTaskRecord(active, taskId, ownerSessionId);
    if (!isBeadsTaskEpisodeOwnership(active) || active.status !== "active"
        || active.integrationBranch !== integrationBranch
        || active.operationId !== admission.operationId || active.baseRef !== codeHead
        || active.head !== codeHead) {
      throw new Error("Beads task Episode allocation returned without the exact active reservation identity");
    }
    taskIntegrationBranch(git, projectRoot, integrationBranch);
    exactBeadsResourceIdentity(active, result);
    const currentTask = exactBeadsAdmissionTask(
      resolveProvider(projectRoot, taskId, runner), taskId, projectRoot,
    );
    return { ...active, reused: result.reused, beadsTaskMutation: inProgressPublication, currentTask };
  } catch (error) {
    if (!inProgressPublication || !projectRoot) throw error;
    let ownership: unknown;
    try { ownership = store.read(projectRoot, ownerSessionId); }
    catch (readError) { ownership = { readError: taskAdmissionError(readError) }; }
    throw new Error(`Beads task Episode creation failed: ${taskAdmissionError(error)}. Native admission result: ${JSON.stringify(inProgressPublication)}. Current ownership: ${JSON.stringify(ownership)}`);
  }
}

function hasIndependentBacklogStore(provider: ReturnType<typeof detectTaskProvider>): boolean {
  if (provider.kind !== "selected" || provider.evidence.provider !== "backlog") return false;
  try { return lstatSync(join(provider.evidence.storeDir, ".git")).isDirectory(); }
  catch { return false; }
}

/** Public creation and existing-operation recovery need identity, not a native snapshot. */
export async function resolveIndependentBacklogCreationSelection(
  cwd: string, taskId: string, dependencies: TaskEpisodeCreationDependencies = {},
): Promise<{ provider: "backlog"; projectRoot: string; taskId: string; taskPath: string } | null> {
  const runner = dependencies.admissionRunner ?? new ProcessCommandRunner();
  const provider = (dependencies.providerDetector ?? detectTaskProvider)(cwd, runner);
  if (!hasIndependentBacklogStore(provider) || provider.kind !== "selected") return null;
  const selected = await readBacklogCreationIdentity(provider.projectRoot, taskId);
  return { provider: "backlog", projectRoot: provider.projectRoot, taskId: selected.id, taskPath: selected.path };
}

/** The existing-operation entrance also resolves branch-local identity without a snapshot. */
export async function resolveBranchLocalBacklogCreationSelection(
  cwd: string, taskId: string, dependencies: TaskEpisodeCreationDependencies = {},
): Promise<{ provider: "backlog"; projectRoot: string; taskId: string } | null> {
  const runner = dependencies.admissionRunner ?? new ProcessCommandRunner();
  const provider = (dependencies.providerDetector ?? detectTaskProvider)(cwd, runner);
  if (provider.kind !== "selected" || provider.evidence.provider !== "backlog" || hasIndependentBacklogStore(provider)) return null;
  const selected = await readBacklogCreationIdentity(provider.projectRoot, taskId);
  return { provider: "backlog", projectRoot: provider.projectRoot, taskId: selected.id };
}

async function admitIndependentBacklogCreation(
  projectRoot: string, integrationBranch: string, taskId: string, ctx: ExtensionContext,
  options: TaskEpisodeAdmissionOptions, dependencies: TaskEpisodeCreationDependencies,
  runner: CommandRunner, git: TaskEpisodeAdmissionGit, store: EpisodeOwnershipStore,
): Promise<TaskEpisodeCreationResult> {
  const ownerSessionId = ctx.sessionManager.getSessionId();
  const requireUnowned = () => {
    const existing = store.read(projectRoot, ownerSessionId);
    if (existing && existing.status !== "inactive") throw new Error("Non-terminal Episode ownership already exists; inspect it instead of creating another Episode");
  };
  const selected = await readBacklogCreationIdentity(projectRoot, taskId);
  requireUnowned();
  let published: Awaited<ReturnType<typeof publishBacklogCreationHistory>> | undefined;
  try {
    const reservation = await withStreamedEpisodeAdmissionLock(projectRoot, async () => {
      requireUnowned();
      taskIntegrationBranch(git, projectRoot, integrationBranch);
      if (!hasIndependentBacklogStore(detectTaskProvider(projectRoot, runner))) throw new Error("Independent Backlog topology changed before admission");
      const tracked = runner.run("git", ["--literal-pathspecs", "ls-files", "--error-unmatch", "--", selected.path],
        { cwd: projectRoot, allowFailure: true });
      if (tracked.status !== 1) throw new Error("Independent Backlog creation requires a task path outside the code index");
      const baseRef = git.head(projectRoot);
      published = await publishBacklogCreationHistory({
        primaryRoot: projectRoot, targetWorktree: projectRoot, taskId, taskPath: selected.path,
        edits: [{ option: "--status", value: "In Progress" }], commitMessage: `chore: admit ${taskId} episode`, runner,
      });
      taskIntegrationBranch(git, projectRoot, integrationBranch);
      return reserveStreamedBacklogTaskEpisodeOwnership({
        projectRoot, publication: published, ownerSessionId, engine: options.engine, baseRef, integrationBranch,
        ...(options.projectSetupId ? { projectSetupId: options.projectSetupId } : {}),
        ...(options.routingEnvironmentId ? { routingEnvironmentId: options.routingEnvironmentId } : {}),
        ...(dependencies.reservationOperationId ? { operationId: dependencies.reservationOperationId } : {}),
      }, { git, now: dependencies.now, ownership: {
        read: (root, owner) => store.read(root, owner),
        write: (root, record) => {
          taskIntegrationBranch(git, projectRoot, integrationBranch);
          store.write(root, record);
        },
      } });
    });
    taskIntegrationBranch(git, projectRoot, integrationBranch);
    const result = await (dependencies.allocateTaskEpisode ?? allocateReservedTaskEpisode)(taskId, ctx, dependencies);
    const stored = store.read(projectRoot, ownerSessionId);
    if (!stored) throw new Error("Independent Backlog allocation returned without durable ownership");
    const active = parseEpisodeOwnership(stored, "independent Backlog admission result");
    exactOwnedTaskRecord(active, taskId, ownerSessionId);
    if (!isPublishedBacklogTaskEpisodeOwnership(active) || active.status !== "active" || active.baseRef !== reservation.baseRef
        || active.operationId !== reservation.operationId || active.integrationBranch !== integrationBranch || active.taskPath !== selected.path) {
      throw new Error("Independent Backlog allocation returned without the exact active reservation identity");
    }
    taskIntegrationBranch(git, projectRoot, integrationBranch);
    const currentTask = await readBacklogCreationIdentity(projectRoot, taskId);
    if (currentTask.path !== selected.path) throw new Error("Independent Backlog task path changed after allocation");
    return { ...active, reused: result.reused, currentTask };
  } catch (error) {
    if (!published) throw error;
    throw new Error(`Independent Backlog creation failed after task publication at ${published.publishedHead}: ${taskAdmissionError(error)}. Inspect the same owner/operation; do not replay.`);
  }
}

export async function createTaskEpisode(
  rawTaskId: string,
  _toolCallId: string,
  ctx: ExtensionContext,
  dependencies: TaskEpisodeCreationDependencies = {},
  options: TaskEpisodeAdmissionOptions,
): Promise<TaskEpisodeCreationResult> {
  if (options.operationId !== undefined) {
    if (!options.operationId || (options.sessionId !== undefined && !options.sessionId)) {
      throw new Error("Existing-operation and session addresses cannot be empty");
    }
    return (dependencies.allocateTaskEpisode ?? allocateReservedTaskEpisode)(rawTaskId, ctx, dependencies, undefined,
      { operationId: options.operationId, ...(options.sessionId ? { sessionId: options.sessionId } : {}) });
  }
  if (options.sessionId) throw new Error("A session binding requires an exact existing operation ID");
  const runner = dependencies.admissionRunner ?? new ProcessCommandRunner();
  const provider = (dependencies.providerDetector ?? detectTaskProvider)(ctx.cwd, runner);
  if (provider.kind === "selected" && provider.evidence.provider === "beads") {
    return createBeadsTaskEpisode(rawTaskId, ctx, dependencies, options, runner);
  }
  const git = dependencies.admissionGit ?? new CliTaskEpisodeAdmissionGit();
  const store = dependencies.ownership ?? defaultOwnershipStore;
  const resolveTask = dependencies.taskResolver
    ?? defaultEpisodeTaskResolver(runner);
  const reserve = dependencies.reserveTaskOwnership ?? reserveTaskEpisodeOwnership;
  const reservePublishedBacklog = dependencies.reservePublishedBacklogTaskOwnership ?? reservePublishedBacklogTaskEpisodeOwnership;
  const allocate = dependencies.allocateTaskEpisode ?? allocateReservedTaskEpisode;
  const taskId = rawTaskId.trim();
  let projectRoot = "";
  let taskPath = "";
  let admissionResult: ConversationTaskStatusCommitResult | undefined;
  let branchLocalStatus: TaskEpisodeCreationResult["branchLocalStatus"];
  let branchLocalAdmissionEvidence: BacklogGitEvidence | undefined;
  let integrationBranch = "";
  let admissionPushError: string | undefined;

  try {
    if (!taskId || /\s/.test(taskId) || taskId.startsWith("-")) {
      throw new Error("Task-native Episode creation requires a canonical Backlog task ID");
    }
    projectRoot = git.repositoryRoot(ctx.cwd);
    if (!samePath(projectRoot, realpathSync(ctx.cwd))) {
      throw new Error("Task-native Episode creation must run from the repository root");
    }
    const project = resolveNearestProjectRoot(ctx.cwd, process.env.HOME ?? "", runner);
    if (!samePath(project.root, projectRoot)) {
      throw new Error("Task-native Episode creation resolved a different project root");
    }
    integrationBranch = taskIntegrationBranch(git, projectRoot);
    if (!ctx.sessionManager.getSessionFile()) throw new Error("Episode creation requires a persisted owner session");
    if (options.engine === "orca" && !options.projectSetupId) {
      throw new Error("Task-native Orca admission requires an exact project setup");
    }
    if (options.engine === "local" && (options.projectSetupId || options.routingEnvironmentId)) {
      throw new Error("Task-native local admission cannot carry Orca placement identity");
    }

    if (hasIndependentBacklogStore(provider)) {
      return await admitIndependentBacklogCreation(projectRoot, integrationBranch, taskId, ctx, options, dependencies, runner, git, store);
    }
    const streamed = provider.kind === "selected" && provider.evidence.provider === "backlog"
      && !dependencies.taskResolver && !dependencies.providerTaskResolver;
    if (streamed) {
      taskPath = (await readBacklogCreationIdentity(projectRoot, taskId)).path;
    } else {
      const selected = resolveTask(projectRoot, taskId);
      if (!selected || selected.taskId !== taskId) {
        throw new Error("Task-native Episode creation requires the exact canonical Backlog task ID");
      }
      if (!samePath(selected.projectRoot, projectRoot)) throw new Error("Task-native Episode task resolved in a different project");
      taskPath = selected.taskPathRelative;
    }
    const existing = store.read(projectRoot, ctx.sessionManager.getSessionId());
    if (existing && existing.status !== "inactive") {
      const identity = isTaskEpisodeOwnership(existing) ? existing.taskId : existing.sourceLocation;
      throw new Error(`Non-terminal Episode ownership already exists for ${identity}; inspect it instead of creating another Episode`);
    }

    const admission = await withStreamedEpisodeAdmissionLock(projectRoot, async () => {
      if (!streamed) exactAdmissionTask(resolveTask(projectRoot, taskId), taskId, projectRoot, taskPath);
      const lockedExisting = store.read(projectRoot, ctx.sessionManager.getSessionId());
      if (lockedExisting && lockedExisting.status !== "inactive") {
        const identity = isTaskEpisodeOwnership(lockedExisting) ? lockedExisting.taskId : lockedExisting.sourceLocation;
        throw new Error(`Non-terminal Episode ownership already exists for ${identity}; inspect it instead of creating another Episode`);
      }
      taskIntegrationBranch(git, projectRoot, integrationBranch);
      const message = `chore: admit ${taskId} episode`;
      let streamedSelection: BacklogCreationIdentity | undefined;
      const statusOptions: ConversationTaskStatusOptions = {
        taskId, projectRoot, taskPath, status: "In Progress", expectedProvider: "backlog", message,
        runner, git, resolveTask, publishTaskHistory: dependencies.publishTaskHistory,
      };
      let admitted: ConversationTaskStatusCommitResult;
      if (streamed) {
        const currentProvider = detectTaskProvider(projectRoot, runner);
        if (currentProvider.kind !== "selected" || currentProvider.evidence.provider !== "backlog"
            || hasIndependentBacklogStore(currentProvider)) {
          throw new Error("Branch-local Backlog topology changed before admission");
        }
        await makeBacklogGitEvidence({ root: projectRoot, topology: "branch-local", remote: null }, git.head(projectRoot), taskPath, taskId);
        const tracked = runner.run("git", ["--literal-pathspecs", "ls-files", "--error-unmatch", "--", taskPath],
          { cwd: projectRoot, allowFailure: true });
        if (tracked.status !== 0) throw new Error("Branch-local Backlog creation requires the task path in the code index");
        taskIntegrationBranch(git, projectRoot, integrationBranch);
        admitted = await commitBranchLocalBacklogStatus(statusOptions);
      } else {
        admitted = await commitConversationTaskStatus(statusOptions);
      }
      if (!("selection" in admitted)) throw new Error("Expected Backlog task admission result");
      admissionResult = admitted;
      const { commit, taskHistory } = admitted;
      if (streamed && "localTaskEvidence" in admitted) {
        streamedSelection = admitted.selection;
        branchLocalAdmissionEvidence = admitted.localTaskEvidence;
      }
      const reservationBase = {
        projectRoot,
        taskId,
        ownerSessionId: ctx.sessionManager.getSessionId(),
        engine: options.engine,
        baseRef: commit,
        integrationBranch,
        ...(options.projectSetupId ? { projectSetupId: options.projectSetupId } : {}),
        ...(options.routingEnvironmentId ? { routingEnvironmentId: options.routingEnvironmentId } : {}),
        ...(dependencies.reservationOperationId ? { operationId: dependencies.reservationOperationId } : {}),
      };
      const reservationOwnership = {
        read: (root: string, owner?: string) => store.read(root, owner),
        write: (root: string, record: EpisodeOwnershipRecord) => {
          taskIntegrationBranch(git, projectRoot, integrationBranch);
          store.write(root, record);
        },
      };
      const reservation = taskHistory
        ? await reservePublishedBacklog({ ...reservationBase, publication: taskHistory }, {
            ownership: reservationOwnership,
            taskResolver: resolveTask,
            now: dependencies.now,
          })
        : reserve(reservationBase as TaskEpisodeReservationInput, {
            git,
            ownership: reservationOwnership,
            taskResolver: streamedSelection ? () => ({
              taskId, projectRoot, taskPath: resolve(projectRoot, taskPath), taskPathRelative: taskPath,
            }) : resolveTask,
            now: dependencies.now,
          });
      if (reservation.baseRef !== commit || reservation.integrationBranch !== integrationBranch) {
        throw new Error("Task-native Episode reservation did not bind the exact code base and integration branch");
      }
      taskIntegrationBranch(git, projectRoot, integrationBranch);
      return { commit, taskHistory, reservation };
    });
    const { commit, taskHistory, reservation } = admission;
    taskIntegrationBranch(git, projectRoot, integrationBranch);
    admissionPushError = taskHistory ? undefined : bestEffortTaskPush(git, projectRoot);
    if (admissionResult && "localTaskEvidence" in admissionResult) {
      const publishedTaskEvidence = observeBranchLocalStatusPublication(projectRoot, integrationBranch, admissionResult.localTaskEvidence, runner);
      branchLocalStatus = { ...admissionResult, ...(publishedTaskEvidence ? { publishedTaskEvidence } : {}) };
    }

    const result = await allocate(taskId, ctx, branchLocalAdmissionEvidence
      ? { ...dependencies, branchLocalAdmissionEvidence } : dependencies);
    const storedActive = store.read(projectRoot, ctx.sessionManager.getSessionId());
    if (!storedActive) throw new Error("Task-native Episode allocation returned without durable ownership");
    const active = parseEpisodeOwnership(storedActive, "task-native Episode admission result");
    exactOwnedTaskRecord(active, taskId, ctx.sessionManager.getSessionId());
    if (active.status !== "active" || active.baseRef !== commit || active.operationId !== reservation.operationId
        || active.integrationBranch !== integrationBranch) {
      throw new Error("Task-native Episode allocation returned without the exact active reservation identity");
    }
    const creation = { ...active, reused: result.reused, ...(admissionPushError ? { admissionPushError } : {}),
      ...(branchLocalStatus ? { branchLocalStatus } : {}) };
    if (branchLocalStatus) {
      // Allocation returned after delivery. Observe live task facts without
      // treating drift as a failed creation or changing the assignment base.
      try {
        const liveProvider = detectTaskProvider(projectRoot, runner);
        if (liveProvider.kind !== "selected" || liveProvider.evidence.provider !== "backlog"
            || !samePath(liveProvider.projectRoot, projectRoot) || hasIndependentBacklogStore(liveProvider)) {
          return { ...creation, taskObservationFailure: "project-mismatch" };
        }
      } catch {
        return { ...creation, taskObservationFailure: "project-mismatch" };
      }
      try {
        const currentTask = await readBranchLocalStatusIdentity(projectRoot, taskId, runner);
        if (currentTask.id !== taskId) return { ...creation, taskObservationFailure: "native-lookup-failed" };
        if (currentTask.path !== taskPath) return { ...creation, taskObservationFailure: "path-mismatch" };
        return { ...creation, currentTask };
      } catch {
        return { ...creation, taskObservationFailure: "native-lookup-failed" };
      }
    }
    taskIntegrationBranch(git, projectRoot, integrationBranch);
    return { ...creation, currentTask: exactAdmissionTask(resolveTask(projectRoot, taskId), taskId, projectRoot, taskPath) };
  } catch (error) {
    if (!admissionResult || !projectRoot) throw error;
    let ownership: unknown;
    try { ownership = store.read(projectRoot, ctx.sessionManager.getSessionId()); }
    catch (readError) { ownership = { readError: taskAdmissionError(readError) }; }
    throw new Error(`Backlog task Episode creation failed: ${taskAdmissionError(error)}. Native admission result: ${JSON.stringify(branchLocalStatus ?? admissionResult)}. Current ownership: ${JSON.stringify(ownership)}.${admissionPushError ? ` Code push failure: ${admissionPushError}` : ""}`);
  }
}

export async function createSpecEpisode(
  rawLocation: string,
  _toolCallId: string,
  ctx: ExtensionContext,
  dependencies?: EpisodeDependencies,
  options: EpisodeCreationOptions = {},
): Promise<EpisodeResult> {
  const git = dependencies?.git ?? new CliGitAdapter();
  const filesystem = dependencies?.filesystem ?? new NodeFilesystemAdapter();
  const store = dependencies?.ownership ?? defaultOwnershipStore;
  const orca = dependencies?.orca ?? new CliOrcaAdapter();
  let publisher = dependencies?.publisher;
  let record: LegacyEpisodeOwnershipRecord | undefined;
  let repo = "";
  try {
    const source = resolveFutureLocationSyntax(ctx.cwd, rawLocation);
    if (!source) throw new Error("Invalid future-plan source location");
    repo = git.repositoryRoot(source.projectRoot);
    if (resolve(repo) !== resolve(source.projectRoot)) throw new Error("The command must run from the repository root");
    if (!ctx.sessionManager.getSessionFile()) throw new Error("Episode creation requires a persisted owner session");
    if ((ctx.sessionManager.getHeader().rlmDepth ?? 0) !== 0) throw new Error("Episode creation is available only from a top-level project Conversation");
    const ownerSessionId = ctx.sessionManager.getSessionId();
    publisher ??= new PrimeSessionPublisher(undefined, runtimeSessionManagerClass(ctx.sessionManager));
    const existing = store.read(repo, ownerSessionId);
    if (existing && existing.status !== "inactive") {
      exactOwnedRecord(existing, source.location, ownerSessionId);
      if (options.host && (existing.engine !== "orca" || options.host !== `id:${existing.projectSetupId}`)) {
        throw new Error("Selected host does not match the active retained Episode placement");
      }
      if (existing.status !== "active") throw new EpisodeStateUncertainError(`Existing Episode ownership is ${existing.status}; inspect exact resources before continuing. No assignment was replayed.`);
      validateWorktreeRecord(existing, git, filesystem, repo);
      if (existing.engine === "orca") {
        const current = await orca.showWorktree(existing.worktreeId!, existing.routingEnvironmentId);
        if (current.identity !== existing.worktreeIdentity || !samePath(current.path, existing.worktree!)) throw new Error("Existing Orca worktree does not match Episode ownership");
      }
      const session = await durableSession(existing, publisher);
      const route = await reopenIfNeeded(existing, session, ctx, publisher, store, repo);
      return { ...route.record, reused: true };
    }
    const selected = validateFutureLocation(ctx.cwd, rawLocation);
    if (!selected) throw new Error("Invalid future-plan folder");
    assertGrandfatheredLegacySpecification(selected.projectRoot, selected.location);
    const implementation = ["IMPLEMENTATION_PLAN.md", "EXECUTION_PLAN.md"]
      .map((name) => join(selected.folder, name))
      .find((path) => {
        try {
          const stat = lstatSync(path);
          return stat.isFile() && !stat.isSymbolicLink() && meaningfulTaskImplementationPlan(readFileSync(path, "utf8"));
        } catch { return false; }
      });
    if (!implementation) throw new Error("Retained Episode creation requires a readable meaningful implementation plan");
    // Capture the current ready bundle at the concrete fresh-create boundary.
    // This is factual copy-integrity data, not an earlier invocation receipt.
    const approvedBundleDigest = bundleContentDigest(selected.folder);
    const baseRef = git.head(repo);
    const operationId = randomUUID();
    const worktreeName = `${basename(repo)}-${selected.slug}-episode-${operationId.slice(0, 8)}`;
    const executePromptAtRoot = canonicalWorkflowPrompt(repo, "execute", { location: { tag: "operator-episode-source", value: selected.location }, ownerSessionId });
    if (!executePromptAtRoot) throw new Error("Project is missing .agents/skills/execute/SKILL.md");

    let setups: OrcaProjectSetup[];
    try { setups = await orca.listReadySetups(repo); }
    catch (error) {
      if (!(error instanceof OrcaUnavailableError)) throw error;
      if (options.host) throw new Error(`Explicit Episode host ${options.host} could not be resolved because Orca inventory is unavailable`);
      const branch = `episode/${selected.slug}-${operationId.slice(0, 8)}`;
      const worktree = resolve(dirname(repo), worktreeName);
      if (filesystem.exists(worktree) || git.worktrees(repo).some((entry) => samePath(entry.path, worktree))) throw new Error(`Episode worktree path already exists: ${worktree}`);
      record = updated(
        newRecord({ selected, ownerSessionId, operationId, engine: "local", baseRef, bundleDigest: approvedBundleDigest, worktreeName }),
        { worktree, branch, head: baseRef },
      );
      store.write(repo, record);
      git.createWorktree(repo, branch, worktree, baseRef);
      git.assertCleanWorktree(worktree);
      filesystem.promoteBundle(worktree, selected.slug, selected.folder, approvedBundleDigest);
      if (!filesystem.hasActiveLegacyPlanFiles(worktree)) throw new Error("Promoted legacy Episode is missing its active specification and implementation plan");
      const head = git.commitPromotion(worktree, selected.slug);
      if (bundleContentDigest(selected.folder) !== approvedBundleDigest) {
        throw new EpisodeStateUncertainError("Approved bundle changed after local Episode promotion");
      }
      const executePrompt = canonicalWorkflowPrompt(worktree, "execute", { location: { tag: "operator-episode-source", value: selected.location }, ownerSessionId });
      if (!executePrompt) throw new Error("Episode worktree is missing .agents/skills/execute/SKILL.md");
      const model = ctx.model ? { provider: ctx.model.provider, id: ctx.model.id } : undefined;
      const published = await publisher.createFresh({
        worktree, sessionName: `${selected.slug}-episode`, model,
        onAllocated: (identity) => {
          record = updated(record!, { head, episodeId: identity.sessionId, episodeSessionFile: identity.sessionFile });
          store.write(repo, record);
        },
      });
      record = updated(record, { head, episodeId: published.sessionId, episodeSessionFile: published.sessionFile, episodeActiveSessionId: published.activeSessionId });
      store.write(repo, record);
      await publisher.deliverExecute(published.activeSessionId, executePrompt);
      record = updated(record, { status: "active", uncertaintyReason: undefined }); store.write(repo, record);
      return { ...record, reused: false };
    }

    const setup = await selectSetup(setups, options.host, ctx);
    record = newRecord({ selected, ownerSessionId, operationId, engine: "orca", baseRef, bundleDigest: approvedBundleDigest, setup, worktreeName });
    store.write(repo, record);
    const worktree = await orca.createWorktree({ setup, name: worktreeName, baseRef });
    if (worktree.projectSetupId !== setup.id || worktree.head !== baseRef) throw new EpisodeStateUncertainError("Orca worktree binding does not match the selected setup and base ref");
    record = updated(record, {
      worktreeId: worktree.id, worktreeIdentity: worktree.identity, worktree: worktree.path,
      branch: worktree.branch, head: worktree.head,
    });
    store.write(repo, record);
    git.assertCleanWorktree(worktree.path);
    filesystem.promoteBundle(worktree.path, selected.slug, selected.folder, approvedBundleDigest);
    if (!filesystem.hasActiveLegacyPlanFiles(worktree.path)) throw new Error("Promoted legacy Episode is missing its active specification and implementation plan");
    const promotedHead = git.commitPromotion(worktree.path, selected.slug);
    if (bundleContentDigest(selected.folder) !== approvedBundleDigest) {
      throw new EpisodeStateUncertainError("Approved bundle changed after Orca Episode promotion");
    }
    record = updated(record, { head: promotedHead }); store.write(repo, record);
    const executePrompt = canonicalWorkflowPrompt(worktree.path, "execute", { location: { tag: "operator-episode-source", value: selected.location }, ownerSessionId });
    if (!executePrompt) throw new Error("Episode worktree is missing .agents/skills/execute/SKILL.md");
    const before = new Set((await publisher.list()).map((session) => session.sessionId).filter((value): value is string => Boolean(value)));
    const launchAutomationName = `prime-claw-launch-${operationId}`;
    record = updated(record, { launchAutomationName }); store.write(repo, record);
    const automationId = await orca.createLaunchAutomation({
      worktreeId: worktree.id, name: launchAutomationName, prompt: executePrompt,
      routingEnvironmentId: setup.routingEnvironmentId,
    });
    record = updated(record, { launchAutomationId: automationId }); store.write(repo, record);
    const runId = await orca.runAutomation(automationId, setup.routingEnvironmentId);
    record = updated(record, { launchRunId: runId }); store.write(repo, record);
    const binding = await waitForOrcaBinding({
      before, worktree, publisher, orca, routingEnvironmentId: setup.routingEnvironmentId,
      wait: dependencies?.wait ?? ((ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms))),
      attempts: dependencies?.bindingAttempts ?? 240,
    });
    if (!binding.published.activeSessionId) throw new EpisodeStateUncertainError("Fresh Episode session has no active routing identity");
    record = updated(record, {
      episodeId: binding.published.sessionId, episodeSessionFile: binding.published.sessionFile,
      episodeActiveSessionId: binding.published.activeSessionId, terminalHandle: binding.terminal.handle,
    });
    store.write(repo, record);
    await orca.removeAutomation(automationId, setup.routingEnvironmentId);
    const retained = (await orca.listTerminals(worktree.id, setup.routingEnvironmentId))
      .find((terminal) => terminal.handle === binding.terminal.handle && terminal.connected && terminal.writable
        && terminal.agentIdentity === "prime-agent" && terminal.visible
        && samePath(terminal.worktreePath, worktree.path)
        && terminal.tabId === binding.terminal.tabId && terminal.leafId === binding.terminal.leafId);
    if (!retained) throw new EpisodeStateUncertainError("Prime Agent tab was not retained after launch automation removal");
    record = updated(record, {
      status: "active", launchAutomationId: undefined, launchRunId: undefined, uncertaintyReason: undefined,
    });
    store.write(repo, record);
    return { ...record, reused: false };
  } catch (error) {
    if (record && repo) markUncertain(store, repo, record, error);
    throw error;
  } finally { try { publisher?.close(); } catch { /* do not mask lifecycle result */ } }
}
