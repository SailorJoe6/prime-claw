import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

import yaml from "../extension-support/vendor/yaml/yaml.cjs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import {
  createSpecEpisode,
  createTaskEpisode,
  resolveIndependentBacklogCreationSelection,
  resolveBranchLocalBacklogCreationSelection,
  episodeResultText,
  finalizeTaskEpisodeCleanup,
  handoffSpecEpisode,
  handoffTaskEpisode,
  continueTaskEpisodeExecute,
  ExecuteOnlyBacklogEvidenceError,
  resolveTaskEpisodePlacement,
  restoreBlockedSpecEpisode,
  transitionSpecEpisodeToTaskOwnership,
  CliTaskEpisodeCleanupGit,
  type EpisodeDependencies,
  type EpisodeOwnershipTransitionDependencies,
  type TaskEpisodeAdmissionOptions,
  type TaskEpisodeCleanupDependencies,
  type TaskEpisodeCleanupOutcome,
  type TaskEpisodeUpstreamDisposition,
  type TaskEpisodeCreationDependencies,
  type TaskEpisodeHandoffDependencies,
  type TaskEpisodePlacementDependencies,
} from "../extension-support/spec-episode.ts";
import { CliTaskEpisodeCleanupAdapter } from "../extension-support/task-episode-cleanup.ts";
import {
  admitPrepChain,
  admitProviderTaskPrepChain,
  planningProviderPromptContext,
  type PrepChainWorkflow,
  type PrepChainAdmissionResult,
  type ProviderTaskPrepChainAdmissionResult,
  type ProviderTaskResolver,
  type TaskPrepChainWorkflow,
} from "../extension-support/prep-chain.ts";
import {
  assertConversationPromotionReady,
  conversationGuideText,
  registerConversationOversight,
} from "../extension-support/conversation-oversight.ts";
import { closeEpisodeOwnership } from "../extension-support/episode-close.ts";
import {
  resolveFutureLocationSyntax,
  type BacklogTaskSelection,
} from "../extension-support/reviewed-plan-support.ts";
import { isLegacyEpisodeOwnership, readEpisodeOwnership, type LegacyEpisodeOwnershipRecord } from "../extension-support/episode-ownership.ts";
import { observeBacklogReadiness, resolveSynchronizedProviderTask } from "../extension-support/task-history-workspace.ts";
import { readBacklogCreationIdentity } from "../extension-support/backlog-creation-identity.ts";
import { detectTaskProvider, requireLiveProvider, resolveBeadsProviderTask } from "../extension-support/task-providers.ts";
import {
  assertGrandfatheredLegacySpecificationFile,
} from "../extension-support/legacy-specification-inventory.ts";
import { assertLiveLegacyEpisodeFiles } from "../extension-support/legacy-workflow.ts";

function asBacklogProviderResolver(
  resolver: (cwd: string, rawTaskId: string) => BacklogTaskSelection | null,
): ProviderTaskResolver {
  return (cwd, rawTaskId) => {
    const selected = resolver(cwd, rawTaskId);
    return selected ? { provider: "backlog", ...selected } : null;
  };
}

function taskProviderResolver(
  dependencies: TaskImplementationAdmissionDependencies,
): ProviderTaskResolver {
  if (dependencies.providerTaskResolver) return dependencies.providerTaskResolver;
  if (dependencies.taskResolver) return asBacklogProviderResolver(dependencies.taskResolver);
  return resolveSynchronizedProviderTask;
}

/**
 * Native reviewed planning and implementation-promotion boundaries.
 *
 * Skills own semantic authority and readiness in customizable Markdown.
 * Tools resolve task identity and load canonical workflows. They
 * expose no arbitrary command, prompt, branch, worktree, or session controls.
 */

const PLAN_USAGE = "plan_spec requires one exact .ralph/plans/future/<slug> location";
const PLAN_TASK_USAGE = "plan_task requires one exact provider-native task ID";
const IMPLEMENT_USAGE = "implement_spec requires one exact .ralph/plans/future/<slug> location and optional stable id:<project-host-setup-id> host";

const PLAN_PREP_WORKFLOW: PrepChainWorkflow = {
  usage: PLAN_USAGE,
  prepSkillName: "plan-prep",
  phaseSkillName: "plan-spec",
  locationTag: "operator-plan-location",
};
const PLAN_TASK_PREP_WORKFLOW: TaskPrepChainWorkflow = {
  usage: PLAN_TASK_USAGE,
  prepSkillName: "plan-task-prep",
  phaseSkillName: "plan-task",
  locationTag: "operator-plan-task-id",
};
const IMPLEMENT_PREP_WORKFLOW: PrepChainWorkflow = {
  usage: IMPLEMENT_USAGE,
  prepSkillName: "implement-prep",
  phaseSkillName: "implement-spec",
  locationTag: "operator-implementation-location",
};
const IMPLEMENT_TASK_USAGE = "implement_task requires one exact provider-native task ID and optional stable id:<project-host-setup-id> host";
const IMPLEMENT_TASK_PREP_WORKFLOW: TaskPrepChainWorkflow = {
  usage: IMPLEMENT_TASK_USAGE,
  prepSkillName: "implement-task-prep",
  phaseSkillName: "implement-task",
  locationTag: "operator-implementation-task-id",
};


type SpecImplementationSelection = { location: string; host?: string };
type TaskImplementationSelection = { taskId: string; host?: string };

function validTaskToolSelection(taskId: unknown, host: unknown): taskId is string {
  return typeof taskId === "string" && !!taskId && taskId === taskId.trim()
    && !/\s/.test(taskId) && !taskId.startsWith("-")
    && (host === undefined || (typeof host === "string" && /^id:[0-9a-f-]+$/.test(host)));
}

function activeLegacyReplay(
  ctx: ExtensionContext,
  rawLocation: string,
): { projectRoot: string; location: string; record: LegacyEpisodeOwnershipRecord } | null {
  const selected = resolveFutureLocationSyntax(ctx.cwd, rawLocation);
  if (!selected) return null;
  const record = readEpisodeOwnership(selected.projectRoot, ctx.sessionManager.getSessionId());
  if (!record || !isLegacyEpisodeOwnership(record) || record.status !== "active"
    || record.sourceLocation !== selected.location) return null;
  const files = assertLiveLegacyEpisodeFiles(record, "Retained Episode replay");
  assertGrandfatheredLegacySpecificationFile(selected.projectRoot, record.sourceLocation, files.specification);
  return { projectRoot: selected.projectRoot, location: selected.location, record };
}

interface TaskImplementationAdmissionDependencies {
  /** Backlog-only compatibility injection used by existing callers and tests. */
  taskResolver?: (cwd: string, taskId: string) => BacklogTaskSelection | null;
  providerTaskResolver?: ProviderTaskResolver;
  placementResolver?: typeof resolveTaskEpisodePlacement;
  placement?: TaskEpisodePlacementDependencies;
  guideRoot?: string;
}

/** Admit the provider-native compact-first planning chain for one exact task. */
async function admitTaskPlanningPrepChain(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  rawTaskId: string,
  dependencies: Pick<TaskImplementationAdmissionDependencies, "taskResolver" | "providerTaskResolver"> = {},
): Promise<ProviderTaskPrepChainAdmissionResult> {
  const exactInput = rawTaskId.trim();
  return admitProviderTaskPrepChain(
    pi,
    ctx,
    rawTaskId,
    PLAN_TASK_PREP_WORKFLOW,
    "tool",
    taskProviderResolver(dependencies),
    async (_callCtx, task) => {
      if (task.provider === "beads" && task.taskId !== exactInput) {
        throw new Error(`Beads task ${exactInput} resolved to a different canonical ID ${task.taskId}`);
      }
    },
    undefined,
    planningProviderPromptContext,
  );
}

async function resolveImplementationReadiness(
  cwd: string, taskId: string, dependencies: TaskImplementationAdmissionDependencies,
) {
  if (dependencies.taskResolver || dependencies.providerTaskResolver) {
    const task = taskProviderResolver(dependencies)(cwd, taskId);
    if (!task || task.provider === "beads") return task;
    const provider = detectTaskProvider(task.projectRoot);
    const store = provider.kind === "selected" && provider.evidence.provider === "backlog" ? provider.evidence.storeDir : null;
    return backlogReadiness(task.projectRoot, store, task.taskId, task.taskPathRelative);
  }
  const provider = requireLiveProvider(cwd);
  if (provider.evidence.provider === "beads") return resolveBeadsProviderTask(provider.projectRoot, taskId);
  const { projectRoot, evidence } = provider;
  const selected = await readBacklogCreationIdentity(projectRoot, taskId);
  return backlogReadiness(projectRoot, evidence.storeDir, selected.id, selected.path);
}

async function backlogReadiness(projectRoot: string, store: string | null, taskId: string, taskPathRelative: string) {
  return {
    provider: "backlog" as const, projectRoot, taskId, taskPathRelative,
    observation: await observeBacklogReadiness(projectRoot, store, taskId, taskPathRelative),
  };
}

type ImplementationReadiness = NonNullable<Awaited<ReturnType<typeof resolveImplementationReadiness>>>;

/**
 * Admit the task-native compact-first implementation chain. Placement is
 * resolved before either message. Semantic implementation authority belongs to
 * the managed skills, not an ephemeral command-invocation proof.
 */
async function admitTaskImplementationPrepChain(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  selection: TaskImplementationSelection,
  dependencies: TaskImplementationAdmissionDependencies = {},
) {
  const { taskId, host: selectedHost } = selection;
  if (!validTaskToolSelection(taskId, selectedHost)) return { ok: false, message: IMPLEMENT_TASK_USAGE, level: "warning" } as const;
  let placement: TaskEpisodeAdmissionOptions | undefined;
  return admitProviderTaskPrepChain<ImplementationReadiness>(
    pi,
    ctx,
    taskId,
    IMPLEMENT_TASK_PREP_WORKFLOW,
    "tool",
    (cwd, id) => resolveImplementationReadiness(cwd, id, dependencies),
    async (callCtx, task) => {
      if (task.provider === "beads" && task.taskId !== taskId) {
        throw new Error(`Beads task ${taskId} resolved to a different canonical ID ${task.taskId}`);
      }
      const resolvePlacement = dependencies.placementResolver ?? resolveTaskEpisodePlacement;
      placement = await resolvePlacement(task.projectRoot, selectedHost, callCtx, dependencies.placement);
    },
    conversationGuideText({ guideRoot: dependencies.guideRoot }),
    (task) => {
      if (!placement) throw new Error("Task implementation admission lost its selected placement");
      const host = placementHost(placement);
      const facts = `<operator-implementation-task-provider>
${task.provider}
</operator-implementation-task-provider>

<operator-implementation-task-project-root>
${task.projectRoot}
</operator-implementation-task-project-root>

<operator-implementation-task-observation>
${task.provider === "beads" ? JSON.stringify(task.nativeView) : JSON.stringify(task.observation)}
</operator-implementation-task-observation>`;
      const path = task.provider === "backlog" ? `

<operator-implementation-task-path>
${task.taskPathRelative}
</operator-implementation-task-path>` : "";
      return `${facts}${path}${host ? `

<operator-implementation-host>
${host}
</operator-implementation-host>` : ""}`;
    },
  );
}

/** Admit retained implementation readiness without recording invocation proof. */
async function admitSpecImplementationPrepChain(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  selection: SpecImplementationSelection,
  dependencies: Pick<TaskImplementationAdmissionDependencies, "placementResolver" | "placement" | "guideRoot"> = {},
): Promise<PrepChainAdmissionResult> {
  const { location: rawLocation, host: selectedHost } = selection;
  if (!validTaskToolSelection(rawLocation, selectedHost)) return { ok: false, message: IMPLEMENT_USAGE, level: "warning" };
  let host: string | undefined;
  return admitPrepChain(
    pi, ctx, rawLocation, IMPLEMENT_PREP_WORKFLOW, "tool",
    async (callCtx, location) => {
      assertConversationPromotionReady(callCtx, location);
      const replay = activeLegacyReplay(callCtx, location);
      if (replay) {
        host = replay.record.engine === "orca" ? `id:${replay.record.projectSetupId}` : undefined;
        if (selectedHost && selectedHost !== host) throw new Error("Selected host does not match the active retained Episode placement");
        return;
      }
      const selected = resolveFutureLocationSyntax(callCtx.cwd, location);
      if (!selected) throw new Error("Invalid future-plan source location");
      const resolvePlacement = dependencies.placementResolver ?? resolveTaskEpisodePlacement;
      host = placementHost(await resolvePlacement(selected.projectRoot, selectedHost, callCtx, dependencies.placement));
    },
    conversationGuideText({ guideRoot: dependencies.guideRoot }),
    (callCtx, location) => {
      const replay = activeLegacyReplay(callCtx, location);
      return replay ? { projectRoot: replay.projectRoot, location: replay.location } : null;
    },
    () => host ? `<operator-implementation-host>
${host}
</operator-implementation-host>` : undefined,
  );
}

const CONVERSATION_AFTER_HANDOFF_NAME = "conversation-after-handoff";
const CONVERSATION_AFTER_HANDOFF_DEFAULT_THRESHOLD = 0.6;
const CONVERSATION_AFTER_HANDOFF_MIN_THRESHOLD = 0.1;

export type ConversationAfterHandoffResult =
  | { outcome: "prompt-delivered"; threshold: number; usagePercent: number }
  | { outcome: "skipped"; reason: string; error?: boolean };

export type ConversationAfterHandoffHook = (
  pi: ExtensionAPI,
  ctx: ExtensionContext,
) => Promise<ConversationAfterHandoffResult>;

function boundedCompactionReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > 200 ? `${message.slice(0, 197)}...` : message;
}

/**
 * Normalize one configured threshold_percent value to the internal 0-1 scale.
 * Bare numbers in [0, 1] are ratios; bare numbers above 1 are percentages; a
 * percent suffix always means a percentage. Zero disables the feature;
 * anything else must normalize to [0.1, 1] inclusive.
 */
export function normalizeConversationCompactionThreshold(
  raw: unknown,
): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof raw !== "number" && typeof raw !== "string") {
    return { ok: false, error: "threshold_percent must be a numeric scalar" };
  }
  const text = (typeof raw === "number" ? String(raw) : raw).trim();
  if (!text) return { ok: false, error: "threshold_percent is empty" };
  const percentSuffixed = text.endsWith("%");
  const numericText = (percentSuffixed ? text.slice(0, -1) : text).trim();
  if (!numericText) return { ok: false, error: "threshold_percent has no numeric value" };
  const value = Number(numericText);
  if (!Number.isFinite(value)) {
    return { ok: false, error: `threshold_percent is not a finite number: ${JSON.stringify(text)}` };
  }
  if (value < 0) return { ok: false, error: "threshold_percent must not be negative" };
  const normalized = percentSuffixed ? value / 100 : value <= 1 ? value : value / 100;
  if (normalized === 0) return { ok: true, value: 0 };
  if (normalized < CONVERSATION_AFTER_HANDOFF_MIN_THRESHOLD || normalized > 1) {
    return { ok: false, error: `threshold_percent ${JSON.stringify(text)} normalizes outside the 10-100% range` };
  }
  return { ok: true, value: normalized };
}

/**
 * Best-effort Conversation compaction trigger after one successful canonical
 * Episode handoff dispatch. Reads the project-local managed workflow once for
 * both policy and prompt, validates its threshold_percent setting, compares
 * current context utilization strictly above the threshold, and steers the
 * workflow prompt. Every failure or skip is a bounded result, never a throw:
 * a compaction-side problem must not reverse or repeat the admitted handoff.
 */
export async function maybeDeliverConversationAfterHandoff(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
): Promise<ConversationAfterHandoffResult> {
  const workflowPath = join(ctx.cwd, ".prime-claw", "workflows", `${CONVERSATION_AFTER_HANDOFF_NAME}.md`);
  let content: string;
  try {
    if (!existsSync(workflowPath) || !statSync(workflowPath).isFile()) {
      return { outcome: "skipped", reason: `${CONVERSATION_AFTER_HANDOFF_NAME} workflow is not installed at .prime-claw/workflows/${CONVERSATION_AFTER_HANDOFF_NAME}.md`, error: true };
    }
    content = readFileSync(workflowPath, "utf8");
  } catch (error) {
    return { outcome: "skipped", reason: `${CONVERSATION_AFTER_HANDOFF_NAME} workflow is unreadable: ${boundedCompactionReason(error)}`, error: true };
  }
  const normalizedContent = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (normalizedContent.startsWith("---") && normalizedContent.indexOf("\n---", 3) === -1) {
    return { outcome: "skipped", reason: `${CONVERSATION_AFTER_HANDOFF_NAME} workflow has an unterminated frontmatter header`, error: true };
  }
  let frontmatter: Record<string, unknown>;
  try {
    // Keep the supported parser's YAML defaults, but do not load the runtime
    // coding-agent barrel through source-mode jiti. The exact local dependency
    // ships with the plugin; only framing and threshold normalization live here.
    const endIndex = normalizedContent.indexOf("\n---", 3);
    const header = normalizedContent.startsWith("---") ? normalizedContent.slice(4, endIndex) : "";
    const parsed = header ? yaml.parse(header) ?? {} : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { outcome: "skipped", reason: `${CONVERSATION_AFTER_HANDOFF_NAME} workflow frontmatter is not a mapping`, error: true };
    }
    frontmatter = parsed;
  } catch (error) {
    return { outcome: "skipped", reason: `${CONVERSATION_AFTER_HANDOFF_NAME} workflow frontmatter is invalid: ${boundedCompactionReason(error)}`, error: true };
  }
  let threshold = CONVERSATION_AFTER_HANDOFF_DEFAULT_THRESHOLD;
  if ("threshold_percent" in frontmatter) {
    const configured = normalizeConversationCompactionThreshold(frontmatter.threshold_percent);
    if (!configured.ok) return { outcome: "skipped", reason: configured.error, error: true };
    threshold = configured.value;
  }
  if (threshold === 0) {
    return { outcome: "skipped", reason: "Conversation after-handoff compaction is disabled (threshold_percent: 0)" };
  }
  const usage = ctx.getContextUsage();
  const percent = usage?.percent;
  if (typeof percent !== "number" || !Number.isFinite(percent)) {
    return { outcome: "skipped", reason: "Conversation context utilization is unknown" };
  }
  if (!(percent / 100 > threshold)) {
    return { outcome: "skipped", reason: `Conversation context utilization ${percent}% is at or below the ${threshold * 100}% threshold` };
  }
  const prompt = `<skill name="${CONVERSATION_AFTER_HANDOFF_NAME}" location="${workflowPath}">
References are relative to ${dirname(workflowPath)}.

${content}
</skill>`;
  try {
    await pi.sendUserMessage(prompt, { deliverAs: "steer" });
  } catch (error) {
    return { outcome: "skipped", reason: `Conversation compaction prompt delivery failed: ${boundedCompactionReason(error)}`, error: true };
  }
  return { outcome: "prompt-delivered", threshold, usagePercent: percent };
}

async function runConversationAfterHandoff(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  dependencies: ReviewedPlanDependencies | undefined,
): Promise<ConversationAfterHandoffResult> {
  const hook = dependencies?.conversationAfterHandoff ?? maybeDeliverConversationAfterHandoff;
  try {
    return await hook(pi, ctx);
  } catch (error) {
    return { outcome: "skipped", reason: `Conversation compaction check failed: ${boundedCompactionReason(error)}`, error: true };
  }
}

const CONVERSATION_COMPACTION_WARNING_LIMIT = 320;

/**
 * Bounded model-visible warning appended to an otherwise successful handoff
 * receipt when the after-handoff compaction attempt was skipped for an
 * error-class reason (invalid configuration, missing or unreadable workflow,
 * delivery failure, hook throw). Ordinary skips (disabled, at or below the
 * threshold, unknown utilization) stay silent in content and remain recorded
 * in details. The warning never changes the receipt: no isError, no retry,
 * and the admitted handoff is unaffected.
 */
function conversationCompactionWarning(result: ConversationAfterHandoffResult): string {
  if (result.outcome !== "skipped" || !result.error) return "";
  const warning = ` Warning: Conversation after-handoff compaction was skipped: ${result.reason}`;
  return warning.length > CONVERSATION_COMPACTION_WARNING_LIMIT
    ? `${warning.slice(0, CONVERSATION_COMPACTION_WARNING_LIMIT - 3)}...`
    : warning;
}

type TaskEpisodePublicActions = {
  create: typeof createTaskEpisode;
  handoff: typeof handoffTaskEpisode;
  continueExecute: typeof continueTaskEpisodeExecute;
  cleanup: typeof finalizeTaskEpisodeCleanup;
};

const DEFAULT_TASK_ACTIONS: TaskEpisodePublicActions = {
  create: createTaskEpisode,
  handoff: handoffTaskEpisode,
  continueExecute: continueTaskEpisodeExecute,
  cleanup: finalizeTaskEpisodeCleanup,
};

type ReviewedPlanDependencies = EpisodeDependencies & EpisodeOwnershipTransitionDependencies & TaskEpisodeCreationDependencies & TaskEpisodeHandoffDependencies & {
  createEpisode?: typeof createSpecEpisode;
  restoreBlockedEpisode?: typeof restoreBlockedSpecEpisode;
  handoffEpisode?: typeof handoffSpecEpisode;
  transitionLegacyOwnership?: typeof transitionSpecEpisodeToTaskOwnership;
  taskResolver?: (cwd: string, rawTaskId: string) => BacklogTaskSelection | null;
  placementResolver?: typeof resolveTaskEpisodePlacement;
  taskActions?: Partial<TaskEpisodePublicActions>;
  taskCleanup?: TaskEpisodeCleanupDependencies["cleanup"];
  taskCleanupGit?: TaskEpisodeCleanupDependencies["cleanupGit"];
  taskCleanupBeadsTransport?: TaskEpisodeCleanupDependencies["beadsTransport"];
  taskCleanupBeadsTaskReader?: TaskEpisodeCleanupDependencies["beadsTaskReader"];
  conversationAfterHandoff?: ConversationAfterHandoffHook;
};

type TaskEpisodeCleanupParams = {
  taskId: string;
  episodeHead: string;
  outcome: TaskEpisodeCleanupOutcome;
  upstreamDisposition?: TaskEpisodeUpstreamDisposition;
};

function placementHost(placement: TaskEpisodeAdmissionOptions): string | undefined {
  return placement.engine === "orca" ? `id:${placement.projectSetupId}` : undefined;
}


async function runTaskEpisodeCleanup(
  params: TaskEpisodeCleanupParams,
  ctx: ExtensionContext,
  dependencies: ReviewedPlanDependencies,
): Promise<Record<string, unknown>> {
  const taskId = params.taskId.trim();
  if (!taskId || /\s/.test(taskId) || taskId.startsWith("-")) {
    throw new Error("Task Episode cleanup requires one exact provider-native task ID");
  }
  const cleanupGit = dependencies.taskCleanupGit ?? new CliTaskEpisodeCleanupGit();
  const projectRoot = cleanupGit.repositoryRoot(ctx.cwd);
  const ownedCleanup = dependencies.taskCleanup
    ? undefined
    : new CliTaskEpisodeCleanupAdapter(projectRoot, params.episodeHead);
  const cleanup = dependencies.taskCleanup ?? ownedCleanup!;
  const actions = { ...DEFAULT_TASK_ACTIONS, ...dependencies.taskActions };
  const guidance = conversationGuideText({ guideRoot: dependencies.guideRoot });
  try {
    const result = await actions.cleanup(
      taskId,
      params.episodeHead,
      params.outcome,
      ctx,
      {
        cleanup,
        cleanupGit,
        upstreamDisposition: params.upstreamDisposition,
        ...(dependencies.ownership ? { ownership: dependencies.ownership } : {}),
        ...(dependencies.taskRunner ? { taskRunner: dependencies.taskRunner } : {}),
        ...(dependencies.taskResolver ? { taskResolver: dependencies.taskResolver } : {}),
        ...(dependencies.taskCleanupBeadsTransport ? { beadsTransport: dependencies.taskCleanupBeadsTransport } : {}),
        ...(dependencies.taskCleanupBeadsTaskReader ? { beadsTaskReader: dependencies.taskCleanupBeadsTaskReader } : {}),
        ...(dependencies.now ? { now: dependencies.now } : {}),
      },
    );
    return { result, guidance };
  } finally {
    ownedCleanup?.close();
  }
}

export function createReviewedPlanExtension(dependencies?: ReviewedPlanDependencies) {
  return function reviewedPlan(pi: ExtensionAPI): void {
    const oversightOptions = { guideRoot: dependencies?.guideRoot };
    registerConversationOversight(pi, oversightOptions);
    pi.registerTool({
      name: "plan_spec",
      label: "Plan reviewed Ralph specification",
      description: "Queue the canonical Ralph planning workflow for one exact .ralph/plans/future/<slug> folder. Planning alone never authorizes implementation. Skills preserve any explicit conditional implementation authority.",
      promptSnippet: "Queue canonical Ralph planning for one reviewed future-plan folder",
      promptGuidelines: [
        "Use the plan-spec skill to interpret planning authority and bind one exact retained .ralph/plans/future/<slug> source before calling plan_spec.",
        "Resolve only within explicit operator selection or bounded delegation; clarify material ambiguity and never invent a retained source.",
        "plan_spec queues planning only and creates no Episode resources. A planning-only request stops for review; explicit conditional implementation authority remains for the skills to interpret.",
        "Treat plan_spec as a terminal routing action: after successful admission, do not continue planning in the current turn.",
      ],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          location: {
            type: "string",
            description: "Exact project-relative .ralph/plans/future/<slug> folder bound by the skill within operator authority",
          },
        },
        required: ["location"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        const result = await admitPrepChain(
          pi,
          ctx,
          params.location,
          PLAN_PREP_WORKFLOW,
          "tool",
        );
        if (!result.ok) {
          return {
            content: [{ type: "text", text: result.message }],
            details: { admission: result.deliveryUncertain ? "unconfirmed" : "rejected", ...(result.deliveryUncertain ? { stage: result.stage } : { admitted: false }), error: result.message },
            isError: true,
          };
        }
        return {
          content: [{
            type: "text",
            text: `Planning admitted for ${result.location}: canonical plan-prep was steered and canonical plan-spec was queued as the sole follow-up. Planning has not completed. This admission adds no implementation authority; the skills retain any explicit conditional instruction.`,
          }],
          details: { admitted: true, location: result.location },
        };
      },
    });

    pi.registerTool({
      name: "plan_task",
      label: "Plan reviewed provider-native task",
      description: "Queue the canonical planning workflows for one provider-native task ID.",
      promptSnippet: "Queue task-native planning workflows",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          taskId: {
            type: "string",
            description: "Provider-native task ID",
          },
        },
        required: ["taskId"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        const result = await admitTaskPlanningPrepChain(pi, ctx, params.taskId, dependencies);
        if (!result.ok) {
          return {
            content: [{ type: "text", text: result.message }],
            details: { admission: result.deliveryUncertain ? "unconfirmed" : "rejected", ...(result.deliveryUncertain ? { stage: result.stage } : { admitted: false }), error: result.message },
            isError: true,
          };
        }
        return {
          content: [{
            type: "text",
            text: `Planning admitted for ${result.taskId}: canonical plan-task-prep was steered and canonical plan-task was queued as the sole follow-up. Planning has not completed.`,
          }],
          details: { admitted: true, taskId: result.taskId },
        };
      },
    });

    pi.registerTool({
      name: "implement_task",
      label: "Review task implementation readiness",
      description: "Queue isolated Episode implementation readiness for one provider-native task ID and optional Episode host. Not for direct implementation.",
      promptSnippet: "Queue isolated task Episode readiness (not direct implementation)",
      promptGuidelines: ["Follow the implement-task skill for placement and readiness."],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          taskId: { type: "string", description: "Provider-native task ID" },
          host: { type: "string", description: "Optional stable id:<project-host-setup-id> placement" },
        },
        required: ["taskId"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        if (!validTaskToolSelection(params.taskId, params.host)) {
          return { content: [{ type: "text", text: IMPLEMENT_TASK_USAGE }], details: { admitted: false, error: IMPLEMENT_TASK_USAGE }, isError: true };
        }
        const result = await admitTaskImplementationPrepChain(
          pi, ctx, { taskId: params.taskId, host: params.host },
          {
            taskResolver: dependencies?.taskResolver,
            providerTaskResolver: dependencies?.providerTaskResolver,
            placementResolver: dependencies?.placementResolver,
            placement: dependencies,
            guideRoot: dependencies?.guideRoot,
          },
        );
        if (!result.ok) {
          return {
            content: [{ type: "text", text: result.message }],
            details: { admission: result.deliveryUncertain ? "unconfirmed" : "rejected", ...(result.deliveryUncertain ? { stage: result.stage } : { admitted: false }), error: result.message },
            isError: true,
          };
        }
        return {
          content: [{ type: "text", text: `Implementation readiness admitted for ${result.taskId}: canonical implement-task-prep was steered and canonical implement-task was queued as the sole follow-up. Readiness has not completed, and no Episode was created by this admission.` }],
          details: { admitted: true, taskId: result.taskId },
        };
      },
    });

    pi.registerTool({
      name: "implement_spec",
      label: "Review retained specification implementation readiness",
      description: "Queue canonical implementation readiness for one exact retained future-plan folder, or its exact active version-1 replay. Admission alone creates no resources.",
      promptSnippet: "Queue canonical readiness for one exact retained specification",
      promptGuidelines: [
        "Use implement_spec for an explicit retained-specification implementation request, including a conditional request to implement only if ready. Planning alone does not authorize implementation.",
        "Bind the exact supported .ralph/plans/future/<slug> source. Clarify a missing or materially ambiguous folder before calling.",
        "Pass an optional stable id:<project-host-setup-id> host only when selected. Carry the selected host through readiness and final creation as factual placement data.",
        "Treat admission as terminal routing, not readiness or creation completion. On delivery uncertainty inspect current state and never retry automatically.",
      ],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          location: { type: "string", description: "Exact retained project-relative .ralph/plans/future/<slug> source location" },
          host: { type: "string", description: "Optional stable id:<project-host-setup-id> placement" },
        },
        required: ["location"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        if (!validTaskToolSelection(params.location, params.host)) {
          return { content: [{ type: "text", text: IMPLEMENT_USAGE }], details: { admitted: false, error: IMPLEMENT_USAGE }, isError: true };
        }
        const result = await admitSpecImplementationPrepChain(
          pi, ctx, { location: params.location, host: params.host },
          { placementResolver: dependencies?.placementResolver, placement: dependencies, guideRoot: dependencies?.guideRoot },
        );
        if (!result.ok) return {
          content: [{ type: "text", text: result.message }],
          details: { admission: result.deliveryUncertain ? "unconfirmed" : "rejected", ...(result.deliveryUncertain ? { stage: result.stage } : { admitted: false }), error: result.message },
          isError: true,
        };
        return {
          content: [{ type: "text", text: `Implementation readiness admitted for ${result.location}: canonical implement-prep was steered and canonical implement-spec was queued as the sole follow-up. Readiness has not completed, and no Episode was created by this admission.` }],
          details: { admitted: true, location: result.location },
        };
      },
    });

    pi.registerTool({
      name: "create_spec_episode",
      label: "Create specification episode",
      description: "Create or return the one isolated Episode for an exact implementation-ready retained future-plan source. Resolve current bundle integrity and safe placement directly; no prior entry invocation proof is required.",
      promptSnippet: "Promote one reviewed future-plan folder or return its exact active retained Episode",
      promptGuidelines: [
        "Call create_spec_episode only after the current implement-spec readiness workflow finds its exact selected bundle complete and implementation-ready, or verifies an exact active retained replay whose obsolete source folder is absent.",
        "Pass the exact future-folder source location and the same optional stable host carried by readiness. The managed skill owns semantic implementation authority; no prior entry invocation proof is required.",
        "Fresh creation makes one fresh Episode with one fixed execute assignment; an exact active replay preserves its resources and sends no assignment; never send an initial handoff or a second assignment.",
      ],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          location: {
            type: "string",
            description: "Exact project-relative .ralph/plans/future/<slug> folder bound by the skill within operator authority",
          },
          host: { type: "string", description: "Optional stable id:<project-host-setup-id> selected during readiness" },
        },
        required: ["location"],
        additionalProperties: false,
      } as any,
      async execute(toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          if (!validTaskToolSelection(params.location, params.host)) {
            throw new Error("Specification Episode creation requires one exact future-plan location and optional stable id:<project-host-setup-id> host");
          }
          assertConversationPromotionReady(ctx, params.location);
          const createEpisode = dependencies?.createEpisode ?? createSpecEpisode;
          const result = await createEpisode(params.location, toolCallId, ctx, dependencies, { host: params.host });
          return {
            content: [{ type: "text", text: episodeResultText(result) }],
            details: result,
          };
        } catch (error) {
          return {
            content: [{ type: "text", text: `Episode creation failed: ${error instanceof Error ? error.message : String(error)}` }],
            details: { error: error instanceof Error ? error.message : String(error) },
            isError: true,
          };
        }
      },
    });

    pi.registerTool({
      name: "create_task_episode",
      label: "Create task Episode",
      description: "Create a task-native Episode for one canonical task ID and optional placement.",
      promptSnippet: "Create one task-native Episode",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          taskId: { type: "string", description: "Canonical provider-native task ID" },
          host: { type: "string", description: "Optional stable id:<project-host-setup-id> placement" },
          operationId: { type: "string", description: "Exact existing allocated operation ID. Without sessionId, requests one launch after the owning Conversation rules out prior delivery and conflicting live launch under implement-task guidance." },
          sessionId: { type: "string", description: "Exact existing durable session ID to bind without an assignment" },
        },
        required: ["taskId"],
        additionalProperties: false,
      } as any,
      async execute(toolCallId, params, _signal, _onUpdate, ctx) {
        const resolver = taskProviderResolver(dependencies ?? {});
        try {
          if (!validTaskToolSelection(params.taskId, params.host)) {
            throw new Error("Task Episode creation requires one exact canonical task ID and optional stable id:<project-host-setup-id> host");
          }
          const useNativeIdentity = !dependencies?.providerTaskResolver && !dependencies?.taskResolver;
          const independent = useNativeIdentity
            ? await resolveIndependentBacklogCreationSelection(ctx.cwd, params.taskId, dependencies)
            : null;
          const streamed = independent ?? (useNativeIdentity
            ? await resolveBranchLocalBacklogCreationSelection(ctx.cwd, params.taskId, dependencies)
            : null);
          const task = streamed ?? resolver(ctx.cwd, params.taskId);
          if (!task) throw new Error(`Task ${params.taskId} is unavailable through the live provider`);
          if (task.provider !== "backlog" && task.provider !== "beads") {
            throw new Error("Task Episode creation requires a supported live task provider");
          }
          if (task.taskId !== params.taskId) {
            throw new Error(`Task ${params.taskId} resolved to a different canonical ID ${task.taskId}`);
          }
          const resolvePlacement = dependencies?.placementResolver ?? resolveTaskEpisodePlacement;
          let placement: TaskEpisodeAdmissionOptions;
          if (params.operationId !== undefined) {
            if (params.sessionId !== undefined && !params.sessionId) throw new Error("An existing session ID cannot be empty");
            const owned = dependencies?.ownership
              ? dependencies.ownership.read(task.projectRoot, ctx.sessionManager.getSessionId())
              : readEpisodeOwnership(task.projectRoot, ctx.sessionManager.getSessionId());
            if (!params.operationId || !owned || owned.version !== 2 || owned.taskId !== task.taskId
                || owned.operationId !== params.operationId || owned.provider !== task.provider
                || (independent && independent.taskPath !== owned.taskPath)
                || (params.host !== undefined && params.host !== `id:${owned.projectSetupId}`)) {
              throw new Error("Existing-operation request does not match exact task ownership and placement");
            }
            placement = { engine: owned.engine, projectSetupId: owned.projectSetupId,
              routingEnvironmentId: owned.routingEnvironmentId, operationId: owned.operationId,
              ...(params.sessionId ? { sessionId: params.sessionId } : {}) };
          } else {
            if (params.sessionId !== undefined) throw new Error("A session binding requires an exact existing operation ID");
            placement = await resolvePlacement(task.projectRoot, params.host, ctx, dependencies);
          }
          const actions = { ...DEFAULT_TASK_ACTIONS, ...dependencies?.taskActions };
          const result = await actions.create(task.taskId, toolCallId, ctx, dependencies, placement);
          const outcome = result.reused ? "No new execute assignment was sent."
            : `One fixed execute assignment was admitted to ${result.episodeId}.`;
          const observation = result.taskObservationFailure
            ? ` Post-allocation Backlog observation unavailable (${result.taskObservationFailure}); this does not change the reported launch or binding facts.`
            : "";
          return {
            content: [{
              type: "text",
              text: `Task Episode ${result.reused ? "returned" : "created"} for ${result.taskId}. ${outcome}${observation} Exact provider-native result: ${JSON.stringify(result)}`,
            }],
            details: result,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { content: [{ type: "text", text: `Task Episode creation failed: ${message}` }], details: { error: message }, isError: true };
        }
      },
    });

    pi.registerTool({
      name: "transition_spec_episode_to_task",
      label: "Transition specification Episode ownership to task",
      description: "Atomically replace one exact live version-1 Episode authority binding with its reviewed task-native binding without changing or recreating Episode resources.",
      promptSnippet: "Transition one exact reviewed specification Episode to task-native ownership",
      promptGuidelines: [
        "Before transition, explicitly author the selected provider-native task through its native CLI: preserve the retained specification and living plan in its native content fields, record the exact legacy source provenance in Backlog references or an exact Beads notes line, publish it, and review that published task together with the bridge candidate.",
        "Call transition_spec_episode_to_task only after the bridge candidate was separately reviewed, merged to canonical primary main, activated user-globally, followed by a full restart, and proven by UAT.",
        "The exact owning Conversation must pass the retained source location, canonical task ID, reviewed primary-main HEAD, and reviewed Episode HEAD, and set confirmedReady true only after all prerequisites are true.",
        "The tool creates no task or workspace. It must prove the selected provider's exact published revision and native task evidence in both primary and Episode workspaces before it atomically replaces authority.",
        "The transition changes ownership authority only. It must preserve the same operation, original legacy code/admission evidence, Episode, session, worktree, branch, and Orca resources and keep the active plan pair present.",
        "Any foreign owner, drift, partial identity, dirty checkout, unsafe code ancestry, unpublished provider state, task mismatch, unavailable evidence, or different replay is a blocker. Never repair or infer values inside this tool; every pre-switch failure leaves version-1 recovery authoritative.",
        "A successful same-binding replay is idempotent. After success, continue only through the selected provider's task-native lifecycle surfaces; plan deletion remains a separate reviewed step.",
      ],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          location: { type: "string", description: "Exact retained .ralph/plans/future/<slug> source bound by active version-1 ownership" },
          taskId: { type: "string", description: "Exact canonical selected-provider task ID that supersedes the retained bundle" },
          mainHead: { type: "string", description: "Exact reviewed and activated canonical primary-main HEAD" },
          episodeHead: { type: "string", description: "Exact reviewed clean Episode branch HEAD merged into main" },
          confirmedReady: { type: "boolean", description: "True only after separate review, merge, global activation, full restart, and successful UAT" },
        },
        required: ["location", "taskId", "mainHead", "episodeHead", "confirmedReady"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          const transition = dependencies?.transitionLegacyOwnership ?? transitionSpecEpisodeToTaskOwnership;
          const result = await transition(
            params.location,
            params.taskId,
            params.episodeHead,
            params.mainHead,
            params.confirmedReady,
            ctx,
            dependencies,
          );
          return {
            content: [{ type: "text", text: result.reused
              ? `Episode ownership already has the exact task-native binding for ${result.record.taskId}; no state changed.`
              : `Episode ownership transitioned atomically to task-native authority for ${result.record.taskId}. The same Episode resources were preserved.` }],
            details: result,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { content: [{ type: "text", text: `Episode ownership transition failed: ${message}` }], details: { error: message }, isError: true };
        }
      },
    });

    pi.registerTool({
      name: "finalize_spec_episode",
      label: "Close specification episode bookkeeping",
      description: "Idempotently clear exact owned episode identity and oversight state after the owning conversation verifies terminal work.",
      promptSnippet: "Close exact episode bookkeeping after verified terminal work",
      promptGuidelines: [
        "Call finalize_spec_episode only after the operator's conversational terminal decision has been carried out and verified for this exact owned episode.",
        "Pass only the exact retained future-folder location used to create the owned episode.",
        "This is a no-UI bookkeeping close. It performs no Git, merge, abandonment, session, worktree, branch, plan archival, or cleanup action.",
        "Keep the active legacy plan pair in place until this bookkeeping close succeeds; plan archival is outside this tool and this repair and requires separate explicit post-terminal legacy authority.",
        "An identical replay is idempotent; any owner, location, identity, or state mismatch remains a blocker.",
      ],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          location: { type: "string", description: "Exact .ralph/plans/future/<slug> folder owned by this conversation" },
        },
        required: ["location"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          const result = closeEpisodeOwnership(params.location, ctx);
          return {
            content: [{ type: "text", text: result.reused
              ? `Episode bookkeeping was already closed for ${params.location}. CONVERSATION capability remains.`
              : `Episode bookkeeping closed for ${params.location}. Oversight is inactive; CONVERSATION capability remains.` }],
            details: { location: params.location, reused: result.reused, episodeId: result.record.episodeId, status: "inactive" },
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { content: [{ type: "text", text: `Episode bookkeeping close failed: ${message}` }], details: { error: message }, isError: true };
        }
      },
    });

    pi.registerTool({
      name: "finalize_task_episode",
      label: "Clean up task Episode resources",
      description: "Remove the exact owned task Episode resources and owner entry, including an unbound failed allocation when authorized.",
      promptSnippet: "Remove exact owned task Episode resources",
      promptGuidelines: [],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          taskId: { type: "string", description: "Canonical task ID" },
          episodeHead: { type: "string", description: "Requested Episode commit OID" },
          outcome: { type: "string", enum: ["merged", "abandoned"], description: "Requested outcome label" },
          upstreamDisposition: { type: "string", enum: ["delete", "retain", "verify-absent"], description: "Requested upstream ref disposition (default: delete)" },
        },
        required: ["taskId", "episodeHead", "outcome"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          const details = await runTaskEpisodeCleanup(params as TaskEpisodeCleanupParams, ctx, dependencies ?? {});
          return {
            content: [{ type: "text", text: `Task Episode requested cleanup verified and ownership closed for ${params.taskId}.\n${JSON.stringify(details)}` }],
            details,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const observation = error && typeof error === "object" && "providerTaskObservation" in error
            ? error.providerTaskObservation : undefined;
          const details = { error: message, taskId: params.taskId, ...(observation ? { providerTaskObservation: observation } : {}) };
          return { content: [{ type: "text", text: `Task Episode cleanup failed: ${message}\n${JSON.stringify(details)}` }], details, isError: true };
        }
      },
    });

    pi.registerTool({
      name: "handoff_task_episode",
      label: "Hand off task Episode",
      description: "Send the canonical handoff/execute chain, or one execute-only continuation, to the task's existing Episode.",
      promptSnippet: "Continue the exact task Episode using the selected canonical delivery mode",
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          taskId: { type: "string", description: "Canonical task ID" },
          guidance: { type: "string", description: "Bounded focus: compaction for ordinary handoff, current execution for execute-only" },
          mode: { type: "string", enum: ["execute-only"], description: "Optional single-stage canonical execute delivery; omit for ordinary handoff" },
        },
        required: ["taskId"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          const actions = { ...DEFAULT_TASK_ACTIONS, ...dependencies?.taskActions };
          const continuationDependencies = {
            ...dependencies, appendEntry: dependencies?.appendEntry ?? ((type, data) => pi.appendEntry(type, data)),
          };
          if (params.mode === "execute-only") {
            const result = await actions.continueExecute(params.taskId, params.guidance ?? "", ctx, continuationDependencies);
            return {
              content: [{ type: "text", text: `Task Episode NEW execute admitted for ${result.taskId}; admission is not completion. Current factual update: ${result.factualUpdate}.\n${JSON.stringify(result)}` }],
              details: result,
            };
          }
          const result = await actions.handoff(params.taskId, params.guidance ?? "", ctx, continuationDependencies);
          const conversationCompaction = await runConversationAfterHandoff(pi, ctx, dependencies);
          return {
            content: [{ type: "text", text: `Task Episode handoff admitted for ${result.taskId}: canonical handoff was admitted and execute queued as the sole follow-up.${conversationCompactionWarning(conversationCompaction)}${result.observationReference ? `

${JSON.stringify(result.observationReference)}` : ""}${result.delivery ? `\n\n${JSON.stringify(result.delivery)}` : ""}` }],
            details: { ...result, conversationCompaction },
          };
        } catch (error) {
          const delivery = error && typeof error === "object" && "delivery" in error ? error.delivery : undefined;
          const transport = !delivery && error && typeof error === "object" && "transport" in error ? error.transport : undefined;
          const executeOnly = params.mode === "execute-only";
          const message = executeOnly ? (error instanceof Error ? error.message : "Execute-only continuation stopped.")
            : transport ? "Daemon preparation stopped before the handoff delivery chain."
            : error instanceof Error ? error.message : "Task Episode handoff stopped.";
          const factualUpdate = executeOnly && error && typeof error === "object" && "factualUpdate" in error ? error.factualUpdate : undefined;
          const observationReference = executeOnly && error && typeof error === "object" && "observationReference" in error ? error.observationReference : undefined;
          const stoppedAt = executeOnly && error && typeof error === "object" && "stoppedAt" in error ? error.stoppedAt : undefined;
          const executeOutcome = executeOnly && error && typeof error === "object" && "executeOutcome" in error ? error.executeOutcome : undefined;
          const backlogEvidenceFailure = executeOnly && error instanceof ExecuteOnlyBacklogEvidenceError
            ? error.backlogEvidenceFailure : undefined;
          const details = { error: message, ...(executeOnly ? { mode: "execute-only" } : {}),
            ...(backlogEvidenceFailure ? { backlogEvidenceFailure } : {}),
            ...(stoppedAt ? { stoppedAt } : {}), ...(executeOutcome ? { executeOutcome } : {}),
            ...(delivery ? { delivery } : {}), ...(transport ? { transport } : {}),
            ...(factualUpdate ? { factualUpdate } : {}), ...(observationReference ? { observationReference } : {}) };
          return { content: [{ type: "text", text: `Task Episode ${executeOnly ? "execute-only continuation" : "handoff"} stopped: ${message}\n${JSON.stringify(details)}` }], details, isError: true };
        }
      },
    });

    pi.registerTool({
      name: "restore_blocked_spec_episode",
      label: "Restore blocked specification episode",
      description: "After the operator explicitly clears the recorded blocker, restore only the exact blocked plan pair for the persisted active version-1 Episode and revalidate its same worktree identity.",
      promptSnippet: "Restore one exact operator-cleared blocked version-1 Episode plan pair",
      promptGuidelines: [
        "Call restore_blocked_spec_episode only after the operator explicitly decides that the recorded unblock condition is satisfied.",
        "Pass only the exact retained future-folder location already bound by active version-1 ownership and set confirmedUnblocked true; never search, infer another Episode, or use this for version 2.",
        "The host requires the canonical primary main Conversation, exact owner, active version-1 record, recorded worktree and branch, absent active pair, one unambiguous readable regular blocked pair, and collision-free destinations.",
        "A successful restore re-reads unchanged ownership and revalidates live active identity. Only then may ordinary handoff continue the same Episode; never create, promote, or fall through to task-native mode.",
      ],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          location: { type: "string", description: "Exact .ralph/plans/future/<slug> folder owned by the blocked version-1 Episode" },
          confirmedUnblocked: { type: "boolean", description: "True only after the operator explicitly accepts the recorded unblock condition" },
        },
        required: ["location", "confirmedUnblocked"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          const restoreEpisode = dependencies?.restoreBlockedEpisode ?? restoreBlockedSpecEpisode;
          const result = await restoreEpisode(params.location, params.confirmedUnblocked, ctx, dependencies);
          return {
            content: [{ type: "text", text: `Blocked Episode plan pair restored for ${result.sourceLocation}. Active identity was revalidated in the same recorded worktree; ordinary handoff may now continue that Episode.` }],
            details: result,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { content: [{ type: "text", text: `Blocked Episode restore failed: ${message}` }], details: { error: message }, isError: true };
        }
      },
    });

    pi.registerTool({
      name: "handoff_spec_episode",
      label: "Hand off specification episode",
      description: "Continue one exact owned idle episode after its owner accepts an in-scope advance, recorded revision, or operator-cleared blocked recovery whose active identity was revalidated: run canonical handoff, then queue canonical execute as its sole follow-up.",
      promptSnippet: "Hand off an exact owned Ralph episode and queue its next execute pass",
      promptGuidelines: [
        "Call handoff_spec_episode only when this exact owner has selected advance after candidate acceptance, revise from accepted findings already recorded inside the approved scope, or continuation after the operator accepted the exact recorded unblock and the restored active version-1 plan identity was revalidated; no new operator transport request is required.",
        "Pass handoff_spec_episode the exact retained future-folder location used to create that episode; never search for or infer another episode.",
        "Pass only optional operator focus or a bounded compaction-focus synthesis of the accepted recorded in-scope findings; never route arbitrary chat, unaccepted findings, product decisions, or scope expansion.",
        "Never call handoff_spec_episode for consult, pause, merge, abandonment, cleanup, or another episode; those boundaries retain their existing operator authority.",
        "Treat handoff_spec_episode as a terminal routing action. Admission does not prove compaction completed; observe the episode before claiming continuation results, and never retry an uncertain result.",
      ],
      executionMode: "sequential",
      parameters: {
        type: "object",
        properties: {
          location: {
            type: "string",
            description: "Exact project-relative .ralph/plans/future/<slug> folder used to create the owned episode",
          },
          guidance: {
            type: "string",
            description: "Optional compaction focus: operator-supplied guidance or the exact owner's bounded synthesis of accepted recorded findings inside the approved scope",
          },
        },
        required: ["location"],
        additionalProperties: false,
      } as any,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          const handoffEpisode = dependencies?.handoffEpisode ?? handoffSpecEpisode;
          const result = await handoffEpisode(
            params.location,
            params.guidance ?? "",
            ctx,
            dependencies,
          );
          const conversationCompaction = await runConversationAfterHandoff(pi, ctx, dependencies);
          return {
            content: [{
              type: "text",
              text: `Episode handoff admitted for ${result.sourceLocation}: canonical handoff was admitted as an ordinary prompt and canonical execute was queued as the sole follow-up. Admission may be immediate or queued; inspect the episode Status/Evidence output before claiming either workflow completed.${conversationCompactionWarning(conversationCompaction)}`,
            }],
            details: { ...result, conversationCompaction },
          };
        } catch (error) {
          return {
            content: [{ type: "text", text: `Episode handoff failed: ${error instanceof Error ? error.message : String(error)}` }],
            details: { error: error instanceof Error ? error.message : String(error) },
            isError: true,
          };
        }
      },
    });
  };
}

export default createReviewedPlanExtension();
