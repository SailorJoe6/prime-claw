import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { appendFileSync, createReadStream, copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import test from "node:test";

import {
  CliOrcaAdapter,
  CliTaskEpisodeAdmissionGit,
  bundleContentDigest,
  commitConversationTaskStatus,
  createSpecEpisode,
  createTaskEpisode,
  handoffTaskEpisode,
  OrcaUnavailableError,
  resolveTaskEpisodePlacement,
} from "../src/prime-agent-plugin/extension-support/spec-episode.ts";
import {
  resolveBacklogTask,
} from "../src/prime-agent-plugin/extension-support/reviewed-plan-support.ts";
import {
  prepareEpisodeTaskHistoryWorkspace,
  prepareTaskHistoryWorkspace,
  publishTaskHistoryMutation,
  TASK_HISTORY_REF,
} from "../src/prime-agent-plugin/extension-support/task-history-workspace.ts";
import {
  readAllEpisodeOwnership,
  readEpisodeOwnership,
  writeEpisodeOwnership,
} from "../src/prime-agent-plugin/extension-support/episode-ownership.ts";
import { reconcileLegacySpecificationInventory } from "../src/prime-agent-plugin/extension-support/legacy-specification-inventory.ts";
import { canonicalWorkflowPrompt } from "../src/prime-agent-plugin/extension-support/workflow-chain.ts";

import { ProcessCommandRunner } from "../src/prime-agent-plugin/extension-support/project-initialization.ts";
import { createReviewedPlanExtension } from "../src/prime-agent-plugin/extensions/reviewed-plan.ts";

const ROOT = realpathSync(join(dirname(fileURLToPath(import.meta.url)), ".."));
const RUNTIME_BACKLOG = "/usr/local/bin/backlog";
const BACKLOG = process.platform === "linux" && existsSync(RUNTIME_BACKLOG)
  ? RUNTIME_BACKLOG
  : join(ROOT, "deps", "backlog", "dist", "backlog");

function git(root, ...args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
}

class FixtureRunner {
  run(command, args, options = {}) {
    const result = spawnSync(command === "backlog" ? BACKLOG : command, args, {
      cwd: options.cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const response = {
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? result.error?.message ?? "",
      status: result.status ?? 1,
    };
    if (response.status !== 0 && !options.allowFailure) {
      throw new Error(`${command} ${args.join(" ")} failed: ${response.stderr || `exit ${response.status}`}`);
    }
    return response;
  }
}

function usePinnedBacklogOnPath(t, binDir = dirname(BACKLOG)) {
  const originalPath = process.env.PATH;
  process.env.PATH = [binDir, originalPath].filter(Boolean).join(":");
  t.after(() => {
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
  });
}

function view(root, taskId = "PRIMECLAW-1") {
  return JSON.parse(execFileSync(BACKLOG, ["task", "view", "--json", "--", taskId], {
    cwd: root,
    encoding: "utf8",
  })).task;
}

function fixture() {
  const rawRoot = mkdtempSync(join(tmpdir(), "prime-claw-task-admission-"));
  const root = realpathSync(rawRoot);
  mkdirSync(join(root, "backlog"), { recursive: true });
  copyFileSync(join(ROOT, "tests", "fixtures", "backlog-admission-config.yml"), join(root, "backlog", "config.yml"));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Prime Claw Test");
  git(root, "config", "user.email", "prime-claw@example.invalid");
  writeFileSync(join(root, "unrelated.txt"), "baseline\n");
  git(root, "add", "--", "backlog/config.yml", "unrelated.txt");
  git(root, "commit", "-q", "-m", "fixture baseline");
  git(root, "branch", "-M", "main");
  execFileSync(BACKLOG, [
    "task", "create", "Task-native admission fixture",
    "--status", "In Planning",
    "--description", "Create one exact Episode",
    "--plan", "1. Create the bounded resource.\n2. Verify exact identity.",
    "--plain",
  ], { cwd: root, encoding: "utf8" });
  const task = view(root);
  git(root, "add", "--", task.path);
  git(root, "commit", "-q", "--only", "-m", "plan exact task", "--", task.path);
  writeFileSync(join(root, "unrelated.txt"), "unrelated working change\n");

  const records = new Map();
  const events = [];
  const ownership = {
    read(_projectRoot, ownerSessionId) {
      const record = ownerSessionId ? records.get(ownerSessionId) ?? null : (records.size <= 1 ? [...records.values()][0] ?? null : null);
      events.push(["ownership-read", record?.status ?? null]);
      return record;
    },
    write(_projectRoot, value) { records.set(value.ownerSessionId, value); events.push(["ownership-write", value.status]); },
  };
  const runner = new FixtureRunner();
  const taskResolver = (cwd, taskId) => resolveBacklogTask(cwd, taskId, runner);
  const ctx = {
    cwd: root,
    model: { provider: "test", id: "model" },
    sessionManager: {
      getSessionId: () => "owner-session",
      getSessionFile: () => join(root, "owner.jsonl"),
      getHeader: () => ({ rlmDepth: 0 }),
    },
  };
  const dependencies = {
    admissionGit: new CliTaskEpisodeAdmissionGit(),
    admissionRunner: runner,
    taskResolver,
    ownership,
    reservationOperationId: "operation-1234",
    now: () => "2026-10-13T09:00:00.000Z",
  };
  return { root, task, ctx, dependencies, ownership, events, get record() { return records.get("owner-session") ?? null; } };
}

function commitPaths(root, ref = "HEAD") {
  const output = git(root, "diff-tree", "--root", "--no-commit-id", "--name-only", "-r", ref, "--");
  return output ? output.split(/\r?\n/) : [];
}

for (const topology of ["independent", "branch-local"]) {
  test(`registered implement_task admits oversized committed Backlog evidence: ${topology}`, async (t) => {
    if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
    usePinnedBacklogOnPath(t);
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-large-readiness-")));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const root = join(dir, "repo");
    const remote = join(dir, "remote.git");
    const workflowDir = join(root, ".prime-claw", "workflows");
    execFileSync("git", ["init", "-q", "-b", "main", root]);
    git(root, "config", "user.name", "Prime Claw Test");
    git(root, "config", "user.email", "prime-claw@example.invalid");
    mkdirSync(workflowDir, { recursive: true });
    for (const name of ["implement-task-prep", "implement-task"]) {
      copyFileSync(join(ROOT, "src", "prime-agent-plugin", "workflows", `${name}.md`), join(workflowDir, `${name}.md`));
    }
    git(root, "add", "-f", "--", ".prime-claw/workflows");
    git(root, "commit", "-qm", "install canonical readiness workflows");
    let store = root;
    if (topology === "independent") {
      execFileSync("git", ["init", "-q", "--bare", remote]);
      git(root, "remote", "add", "origin", remote);
      git(root, "push", "-qu", "origin", "main");
      const prepared = prepareTaskHistoryWorkspace({ primaryRoot: root, runner: new FixtureRunner() });
      assert.equal(prepared.status, "prepared", prepared.detail);
      store = prepared.storeDir;
      git(store, "config", "user.name", "Prime Claw Test");
      git(store, "config", "user.email", "prime-claw@example.invalid");
      git(root, "add", "--", ".gitignore");
      git(root, "commit", "-qm", "ignore independent task store");
    } else {
      mkdirSync(join(root, "backlog"));
      copyFileSync(join(ROOT, "tests", "fixtures", "backlog-admission-config.yml"), join(root, "backlog", "config.yml"));
      git(root, "add", "--", "backlog/config.yml");
      git(root, "commit", "-qm", "track branch-local Backlog configuration");
    }

    const title = "Oversized readiness fixture title";
    const plan = "1. Check the exact readiness evidence reference.";
    const tail = "final readiness fixture note marker";
    const label = "readiness-fixture-" + "x".repeat(70 * 1024);
    const note = "Native readiness fixture notes. ".repeat(2200).trimEnd();
    execFileSync(BACKLOG, ["task", "create", title, "--status", "In Planning", "--plan", plan, "--plain"],
      { cwd: root, stdio: "ignore" });
    const listed = JSON.parse(execFileSync(BACKLOG, ["task", "list", "--json"], { cwd: root, encoding: "utf8" }));
    assert.equal(listed.tasks.length, 1);
    const taskId = listed.tasks[0].id;
    const nativePath = view(root, taskId).path;
    for (let i = 0; i < 18; i += 1) {
      // Keep each argument below the OS limit, and author every byte through Backlog.
      const labelArgs = i === 0 ? ["--add-label", label] : [];
      execFileSync(BACKLOG, ["task", "edit", ...labelArgs, "--append-notes",
        `${note}\nchunk ${i}\n${i === 17 ? tail : ""}`, "--plain", "--", taskId], { cwd: root, stdio: "ignore" });
    }
    const evidencePath = topology === "independent" ? nativePath.replace(/^\.backlog\//, "") : nativePath;
    assert.ok(nativePath.startsWith(topology === "independent" ? ".backlog/tasks/" : "backlog/tasks/"));
    git(store, "add", "--", evidencePath);
    git(store, "commit", "-qm", "commit oversized ticket");
    let publishedHead;
    if (topology === "independent") {
      git(store, "push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
      publishedHead = git(remote, "rev-parse", TASK_HISTORY_REF);
      execFileSync(BACKLOG, ["task", "edit", "--append-notes", "Retained local readiness revision.", "--plain", "--", taskId],
        { cwd: root, stdio: "ignore" });
      git(store, "add", "--", evidencePath);
      git(store, "commit", "-qm", "retain a newer ticket locally");
    }
    const commit = git(store, "rev-parse", "HEAD");
    if (publishedHead) assert.notEqual(commit, publishedHead);
    const blob = git(store, "rev-parse", `${commit}:${evidencePath}`);

    const native = spawn(BACKLOG, ["task", "view", "--json", "--", taskId], {
      cwd: root, stdio: ["ignore", "pipe", "inherit"],
    });
    const nativeClosed = once(native, "close");
    let nativeBytes = 0;
    native.stdout.on("data", (chunk) => { nativeBytes += chunk.length; });
    assert.deepEqual(await nativeClosed, [0, null]);
    assert.ok(nativeBytes > 1024 * 1024, `native stdout was only ${nativeBytes} bytes`);

    const fetchHead = join(store, ".git", "FETCH_HEAD");
    const gitState = (repo) => ({
      refs: git(repo, "show-ref"),
      status: git(repo, "--no-optional-locks", "status", "--porcelain=v1", "-uall"),
      config: git(repo, "config", "--local", "--list"),
      worktrees: git(repo, "worktree", "list", "--porcelain"),
    });
    const snapshot = () => ({
      code: gitState(root),
      store: gitState(store),
      ticketBlob: git(root, "hash-object", "--", nativePath),
      nestedStore: existsSync(join(root, ".backlog")),
      fetchHead: existsSync(fetchHead) ? readFileSync(fetchHead, "utf8") : null,
      ...(publishedHead ? { remoteRefs: git(remote, "show-ref") } : {}),
      ownership: readAllEpisodeOwnership(root),
    });
    const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
      getSessionId: () => "large-readiness-owner", getSessionFile: () => join(dir, "owner.jsonl"),
      getHeader: () => ({ rlmDepth: 0 }),
    } };
    const tools = new Map();
    const events = [];
    const deliveries = [];
    createReviewedPlanExtension({
      async placementResolver(projectRoot, host, callCtx) {
        assert.equal(projectRoot, root);
        assert.equal(host, undefined);
        assert.equal(callCtx, ctx);
        events.push("placement");
        return { engine: "local" };
      },
    })({
      registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {},
      sendUserMessage(prompt, options) { events.push(options.deliverAs); deliveries.push(prompt); },
    });
    const before = snapshot();
    assert.equal(before.ticketBlob, blob, "working ticket must equal the exact committed blob");
    const response = await tools.get("implement_task").execute("registered-readiness", { taskId }, undefined, undefined, ctx);
    assert.deepEqual(snapshot(), before, "readiness must not change code, task history, worktrees, or ownership");
    assert.equal(existsSync(join(root, ".prime-claw", "ownership.json")), false);
    assert.equal(existsSync(ctx.sessionManager.getSessionFile()), false);
    assert.ok(!response.isError, response.details.error?.slice(0, 500));
    assert.deepEqual(response.details, { admitted: true, taskId });
    assert.deepEqual(events, ["placement", "steer", "followUp"]);
    assert.equal(deliveries.length, 2);

    const identityInput = topology === "independent"
      ? `remote:${git(store, "remote", "get-url", "origin")}`
      : `local:${realpathSync(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"))}`;
    for (const [index, workflow] of ["implement-task-prep", "implement-task"].entries()) {
      const prompt = deliveries[index];
      assert.ok(prompt.includes(`<skill name="${workflow}" location="${join(workflowDir, `${workflow}.md`)}">`));
      for (const [key, value] of Object.entries({ id: taskId, provider: "backlog", "project-root": root, path: nativePath })) {
        const tag = `operator-implementation-task-${key}`;
        assert.ok(prompt.includes(`\n<${tag}>\n${value}\n</${tag}>`));
      }
      const observation = [...prompt.matchAll(/\n<operator-implementation-task-observation>\n([^\n]+)\n<\/operator-implementation-task-observation>/g)];
      assert.equal(observation.length, 1);
      assert.ok(Buffer.byteLength(observation[0][1]) < 1024, "the observation must be a compact reference");
      assert.deepEqual(JSON.parse(observation[0][1]), {
        localTaskEvidence: {
          kind: "backlog-git", repository: { topology, identity: createHash("sha256").update(identityInput).digest("hex") },
          commit, path: evidencePath,
        },
        ...(publishedHead ? { publishedHead } : {}),
      });
      for (const text of [title, plan, note.slice(0, 100), tail, label.slice(0, 100)]) {
        assert.ok(!prompt.includes(text), "readiness must not embed native task content");
      }
    }
  });
}

for (const scenario of ["oversized ticket", "retained local advance", "unavailable previous evidence"]) {
  test(`registered independent Backlog create: ${scenario}`, async (t) => {
    if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-large-admission-")));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const root = join(dir, "repo");
    const remote = join(dir, "remote.git");
    execFileSync("git", ["init", "-q", "-b", "main", root]);
    execFileSync("git", ["init", "-q", "--bare", remote]);
    git(root, "config", "user.name", "Prime Claw Test");
    git(root, "config", "user.email", "prime-claw@example.invalid");
    mkdirSync(join(root, ".agents", "skills", "execute"), { recursive: true });
    copyFileSync(join(ROOT, ".agents", "skills", "execute", "SKILL.md"), join(root, ".agents", "skills", "execute", "SKILL.md"));
    git(root, "add", ".agents/skills/execute/SKILL.md");
    git(root, "commit", "-qm", "code baseline");
    git(root, "remote", "add", "origin", remote);
    git(root, "push", "-qu", "origin", "main");
    const prepared = prepareTaskHistoryWorkspace({ primaryRoot: root, runner: new FixtureRunner() });
    assert.equal(prepared.status, "prepared");
    git(prepared.storeDir, "config", "user.name", "Prime Claw Test");
    git(prepared.storeDir, "config", "user.email", "prime-claw@example.invalid");
    git(root, "add", ".gitignore");
    git(root, "commit", "-qm", "ignore independent task store");
    const codeHead = git(root, "rev-parse", "HEAD");

    execFileSync(BACKLOG, ["task", "create", "Oversized native view", "--status", "In Planning",
      "--description", "Exercise the real provider output limit", "--plan", "1. Verify exact Episode identity.", "--plain"],
    { cwd: root, stdio: "ignore" });
    const listed = JSON.parse(execFileSync(BACKLOG, ["task", "list", "--json"], { cwd: root, encoding: "utf8" }));
    const taskId = listed.tasks?.[0]?.id;
    assert.ok(taskId);
    let planned = view(root, taskId); // Discover the native path before adding large fields.
    // Keep each argument comfortably below OS limits. Author all content through Backlog.
    const oversized = scenario === "oversized ticket";
    const headerLabel = "large-header-" + "x".repeat(oversized ? 70 * 1024 : 16);
    const note = "Native task evidence. ".repeat(2800).trimEnd();
    const tail = "final native evidence marker";
    const chunks = oversized ? 18 : 1;
    for (let i = 0; i < chunks; i += 1) {
      const label = i === 0 ? ["--add-label", headerLabel] : [];
      execFileSync(BACKLOG, ["task", "edit", ...label, "--append-notes", `${note}\nchunk ${i}\n${i === chunks - 1 ? tail : ""}`, "--plain", "--", taskId],
        { cwd: root, stdio: "ignore" });
    }
    // Read only bounded metadata for the large ticket and hash its body in chunks.
    const readOversizedTicket = async (worktree, expectedStatus) => {
      const hash = createHash("sha256");
      let headerSeen = false;
      let bodyTail = Buffer.alloc(0);
      for await (const chunk of createReadStream(join(worktree, planned.path), { highWaterMark: 128 * 1024 })) {
        let body = chunk;
        if (!headerSeen) {
          const headerEnd = chunk.indexOf("\n---\n", 4);
          assert.ok(headerEnd > 64 * 1024, "oversized fixture frontmatter must exceed 64 KiB and fit in the first chunk");
          const header = chunk.subarray(0, headerEnd).toString("utf8");
          assert.equal(header.match(/^id: (.+)$/m)?.[1], taskId);
          assert.equal(header.match(/^status: (.+)$/m)?.[1], expectedStatus);
          assert.ok(header.includes(headerLabel), "native label must survive admission");
          body = chunk.subarray(headerEnd + 5);
          headerSeen = true;
        }
        hash.update(body);
        bodyTail = Buffer.concat([bodyTail, body.subarray(-128)]).subarray(-128);
      }
      assert.ok(headerSeen, "oversized fixture must have frontmatter");
      assert.ok(bodyTail.includes(tail), "native notes must retain the final marker");
      return hash.digest("hex");
    };
    let plannedBody;
    if (oversized) {
      const native = spawn(BACKLOG, ["task", "view", "--json", "--", taskId], {
        cwd: root, stdio: ["ignore", "pipe", "inherit"],
      });
      const nativeClosed = once(native, "close");
      let nativeBytes = 0;
      native.stdout.on("data", (chunk) => { nativeBytes += chunk.length; });
      assert.deepEqual(await nativeClosed, [0, null]);
      assert.ok(nativeBytes > 1024 * 1024, "native stdout must exceed Node's default sync buffer");
      plannedBody = await readOversizedTicket(root, "In Planning");
    } else {
      planned = view(root, taskId);
      assert.equal(planned.id, taskId);
      assert.equal(planned.status, "In Planning");
      assert.ok(planned.implementationNotes.endsWith(tail));
      assert.ok(planned.labels.includes(headerLabel));
    }
    git(prepared.storeDir, "add", ".");
    git(prepared.storeDir, "commit", "-qm", "plan oversized task");
    git(prepared.storeDir, "push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
    const plannedTaskHead = git(prepared.storeDir, "rev-parse", "HEAD");

    const trace = join(dir, "checkpoints.tsv");
    const traceBin = join(dir, "trace-bin");
    mkdirSync(traceBin);
    const shellQuote = (value) => `'${value.replaceAll("'", `'"'"'`)}'`;
    // Record only command and cwd, then pass the original args and streams to the pinned CLI.
    writeFileSync(join(traceBin, "backlog"), `#!/bin/sh
  if [ "$1" = task ] && { [ "$2" = view ] || [ "$2" = edit ]; }; then
    printf '%s\t%s\n' "$2" "$(pwd -P)" >> ${shellQuote(trace)}
  fi
  exec ${shellQuote(BACKLOG)} "$@"
  `, { mode: 0o755 });
    usePinnedBacklogOnPath(t, traceBin);
    const owner = "large-admission-owner";
    const ownerFile = join(dir, "owner.jsonl");
    writeFileSync(ownerFile, JSON.stringify({ type: "session", id: owner, cwd: root }) + "\n");
    const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
      getSessionId: () => owner, getSessionFile: () => ownerFile, getHeader: () => ({ rlmDepth: 0 }),
    } };
    const calls = [];
    const publisher = {
      async createFresh(options) {
        calls.push(["create", options.worktree]);
        appendFileSync(trace, `create\t${options.worktree}\n`);
        const identity = { sessionId: "large-admission-episode", sessionFile: join(dir, "episode.jsonl") };
        writeFileSync(identity.sessionFile, JSON.stringify({ type: "session", id: identity.sessionId, cwd: options.worktree }) + "\n");
        await options.onAllocated?.(identity);
        return { ...identity, activeSessionId: "large-admission-route" };
      },
      async deliverExecute(route, prompt) {
        calls.push(["execute", route]);
        appendFileSync(trace, `execute\t${route}\n`);
        assert.ok(prompt.includes(taskId));
        assert.ok(prompt.includes("<provider-task-observation>"));
        assert.ok(!prompt.includes(tail), "execute gets a compact reference rather than the task body");
      },
      close() {},
    };
    let previousHead, fetchedHead, localHead, episodeStore, observation;
    const deliver = publisher.deliverExecute;
    publisher.deliverExecute = async (route, prompt) => {
      observation = JSON.parse(prompt.match(/\n<provider-task-observation>\n([^\n]+)\n<\/provider-task-observation>\n$/)[1]);
      await deliver(route, prompt);
    };
    const tools = new Map();
    createReviewedPlanExtension({
      publisher,
      async placementResolver() { return { engine: "local" }; },
      ...(oversized ? {} : { prepareEpisodeTaskHistory(input) {
        previousHead = git(remote, "rev-parse", TASK_HISTORY_REF);
        if (scenario === "unavailable previous evidence") {
          git(prepared.storeDir, "commit", "--allow-empty", "-qm", "published advance after reservation");
          git(prepared.storeDir, "push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
        }
        fetchedHead = git(remote, "rev-parse", TASK_HISTORY_REF);
        episodeStore = join(input.targetWorktree, ".backlog");
        execFileSync("git", ["clone", "-q", "--branch", "prime-claw/tasks",
          ...(scenario === "unavailable previous evidence" ? ["--no-local", "--depth", "1"] : []), remote, episodeStore]);
        if (scenario === "retained local advance") {
          git(episodeStore, "config", "user.name", "Prime Claw Test");
          git(episodeStore, "config", "user.email", "prime-claw@example.invalid");
          execFileSync(BACKLOG, ["task", "edit", "--append-notes", "retained local marker", "--", taskId],
            { cwd: input.targetWorktree, stdio: "ignore" });
          git(episodeStore, "add", "--", planned.path.replace(/^\.backlog\//, ""));
          git(episodeStore, "commit", "-qm", "retain local ticket advance");
        }
        localHead = git(episodeStore, "rev-parse", "HEAD");
        return prepareEpisodeTaskHistoryWorkspace(input);
      } }),
    })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {}, sendUserMessage() { assert.fail("no extra assignment"); } });
    const response = await tools.get("create_task_episode").execute("registered-admission", { taskId }, undefined, undefined, ctx);
    if (scenario === "unavailable previous evidence") {
      assert.equal(response.isError, true);
      assert.ok(response.details.error.includes(`previous evidence at ${previousHead} is unavailable before session start`), response.details.error);
      assert.deepEqual(calls, []);
      const record = readEpisodeOwnership(root, owner);
      assert.equal(record.providerRevision, previousHead);
      assert.equal(join(record.worktree, ".backlog"), episodeStore);
      assert.equal(git(episodeStore, "rev-parse", "HEAD"), fetchedHead);
      assert.equal(git(remote, "rev-parse", TASK_HISTORY_REF), fetchedHead);
      return;
    }
    assert.ok(!response.isError, response.details.error);
    const result = response.details;
    assert.equal(observation.previousTaskEvidence.commit, observation.previousProviderRevision);
    assert.equal(observation.currentTaskEvidence.commit, observation.publishedProviderRevision);
    if (scenario === "retained local advance") {
      assert.equal(observation.previousTaskEvidence.commit, previousHead);
      assert.equal(observation.publishedProviderRevision, fetchedHead);
      assert.equal(observation.localTaskEvidence.commit, localHead);
      assert.notEqual(localHead, fetchedHead);
    } else assert.equal(observation.localTaskEvidence, undefined);
    assert.equal(result.status, "active");
    assert.equal(result.taskId, taskId);
    assert.equal(result.head, codeHead);
    assert.deepEqual(result.currentTask, { id: taskId, path: planned.path, status: "In Progress" });
    assert.equal(result.taskEvidence.kind, "backlog-git");
    assert.equal(result.taskEvidence.repository.topology, "independent");
    assert.equal(result.taskEvidence.commit, result.providerRevision);
    assert.equal(result.taskEvidence.path, planned.path.replace(/^\.backlog\//, ""));
    assert.equal(result.taskEvidence.task, undefined);
    if (oversized) {
      assert.equal(await readOversizedTicket(result.worktree, "In Progress"), plannedBody,
        "full native body must survive admission byte for byte");
    } else {
      const episodeView = view(result.worktree, taskId);
      assert.equal(episodeView.implementationNotes, scenario === "retained local advance"
        ? `${planned.implementationNotes}\n\nretained local marker` : planned.implementationNotes, "full native notes must survive admission");
    }
    const checkpoints = readFileSync(trace, "utf8").trimEnd().split("\n");
    const edited = checkpoints.indexOf(`edit\t${root}`);
    const episodeRead = checkpoints.indexOf(`view\t${result.worktree}`);
    const created = checkpoints.indexOf(`create\t${result.worktree}`);
    const executed = checkpoints.indexOf("execute\tlarge-admission-route");
    assert.equal(checkpoints.filter((entry) => entry.startsWith("edit\t")).length, 1);
    assert.ok(edited > 0 && checkpoints.slice(0, edited).includes(`view\t${root}`));
    assert.ok(episodeRead > edited && checkpoints.slice(edited + 1, episodeRead).includes(`view\t${root}`));
    assert.ok(created > episodeRead && executed > created);
    assert.ok(checkpoints.slice(executed + 1).includes(`view\t${root}`));
    assert.notEqual(result.providerRevision, plannedTaskHead);
    assert.equal(result.providerRevision, git(remote, "rev-parse", TASK_HISTORY_REF));
    assert.equal(git(join(result.worktree, ".backlog"), "rev-parse", "HEAD"), localHead ?? result.providerRevision);
    const active = readEpisodeOwnership(root, owner);
    assert.equal(active?.status, "active");
    assert.equal(active.providerRevision, result.providerRevision);
    assert.deepEqual(calls, [["create", result.worktree], ["execute", "large-admission-route"]]);
  });
}

function branchLocalCreationFixture(t) {
  usePinnedBacklogOnPath(t);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-branch-local-admission-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "repo");
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  git(root, "config", "user.name", "Prime Claw Test");
  git(root, "config", "user.email", "prime-claw@example.invalid");
  mkdirSync(join(root, "backlog"));
  copyFileSync(join(ROOT, "tests", "fixtures", "backlog-admission-config.yml"), join(root, "backlog", "config.yml"));
  const executeSkill = ".agents/skills/execute/SKILL.md";
  mkdirSync(join(root, dirname(executeSkill)), { recursive: true });
  copyFileSync(join(ROOT, executeSkill), join(root, executeSkill));
  writeFileSync(join(root, "code.txt"), "code baseline\n");
  git(root, "add", "--", "backlog/config.yml", executeSkill, "code.txt");
  git(root, "commit", "-qm", "code baseline");
  const description = "Native branch-local ticket body marker, not part of execute routing";
  const plan = "1. Verify the exact isolated code base.\n2. Preserve the native ticket.";
  execFileSync(BACKLOG, ["task", "create", "Branch-local admission", "--status", "In Planning",
    "--description", description, "--plan", plan, "--plain"], { cwd: root, stdio: "ignore" });
  const planned = view(root);
  const { id: taskId, path: taskPath } = planned;
  assert.equal(planned.status, "In Planning");
  assert.match(taskPath, /^backlog\/tasks\/.*\.md$/);
  return { dir, root, planned, taskId, taskPath, description };
}

// Exercise production reservation, real Git worktree creation, workspace preparation,
// and initial assignment. Only the native session/Orca transport is disposable.
for (const engine of ["local", "orca"]) {
  for (const executeSource of ["ignored", "tracked"]) {
    test(`task Episode provisions public policy before initial assignment: ${engine}, ${executeSource} execute`, async (t) => {
      if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
      const { dir, root, taskId, taskPath } = branchLocalCreationFixture(t);
      const executePath = ".agents/skills/execute/SKILL.md";
      const handoffPath = ".prime-claw/workflows/handoff.md";
      const optionalPath = ".prime-claw/workflows/plan-task.md";
      const discoverablePath = ".agents/skills/design/SKILL.md";
      const trackedExecute = readFileSync(join(root, executePath), "utf8");
      if (executeSource === "ignored") git(root, "rm", "--cached", "--", executePath);
      git(root, "add", "--", taskPath);
      git(root, "commit", "-qm", "plan policy provisioning fixture");
      const excludedPaths = [
        ".prime-claw/templates.json",
        ".prime-claw/template-review.json",
        ".prime-claw/ownership.json",
        ".prime-claw/reconcile.lock",
        ".prime-claw/task-evidence/native.json",
        ".prime-claw/sessions/private.jsonl",
        ".prime-claw/credentials.json",
        ".prime-claw/workflows/not-in-inventory.md",
        ".agents/skills/goals-and-heartbeats/SKILL.md",
        "skills/goals-and-heartbeats/SKILL.md",
        "asset-inventory.json",
        "ROLE_KERNEL.md",
      ];
      // This is the documented local-policy setup, not tracked workflow fixtures.
      const excludeFile = resolve(root, git(root, "rev-parse", "--git-path", "info/exclude"));
      appendFileSync(excludeFile, "\n/.prime-claw/\n/.agents/skills/design/\n" +
        excludedPaths.map((path) => `/${path}\n`).join("") +
        (executeSource === "ignored" ? `/${executePath}\n` : ""));
      const write = (path, text) => {
        mkdirSync(join(root, dirname(path)), { recursive: true });
        writeFileSync(join(root, path), text);
      };
      const handoffBytes = readFileSync(join(ROOT, "src/prime-agent-plugin/workflows/handoff.md"), "utf8") +
        "\nProject-customized handoff ending: preserve this entire local snapshot.\n";
      const primaryExecute = trackedExecute + "\nPrimary-only custom execute ending.\n";
      const expectedExecute = executeSource === "tracked" ? trackedExecute : primaryExecute;
      const optionalBytes = "# Project planning policy\nCustom optional workflow ending.\n";
      const discoverableBytes = "---\nname: design\n---\nCustom discoverable design policy ending.\n";
      write(handoffPath, handoffBytes);
      write(executePath, primaryExecute);
      write(optionalPath, optionalBytes);
      write(discoverablePath, discoverableBytes);
      for (const path of excludedPaths) write(path, `Private or global-only fixture: ${path}\n`);
      assert.equal(git(root, "check-ignore", "--", handoffPath), handoffPath);
      assert.equal(git(root, "ls-files", "--", handoffPath), "");
      if (executeSource === "ignored") {
        assert.equal(git(root, "check-ignore", "--", executePath), executePath);
        assert.equal(git(root, "ls-files", "--", executePath), "");
      } else {
        assert.equal(git(root, "show", `HEAD:${executePath}`) + "\n", trackedExecute);
        assert.notEqual(primaryExecute, trackedExecute, "primary must have dirty execute bytes");
      }
      const indexBefore = git(root, "diff", "--cached", "--binary");
      const setup = { id: "policy-local-setup", projectId: "policy-project", hostId: "local", path: root,
        displayName: "policy fixture", environmentLabel: "local" };
      const owner = "policy-owner";
      const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
        getSessionId: () => owner, getSessionFile: () => join(dir, "owner.jsonl"), getHeader: () => ({ rlmDepth: 0 }),
      } };
      let record, worktree, session, assignment;
      const events = [];
      const ownership = {
        read(_root, selectedOwner) { return !selectedOwner || selectedOwner === owner ? record ?? null : null; },
        write(_root, value) { record = structuredClone(value); },
      };
      const assertPrepared = (path) => {
        assert.equal(readFileSync(join(path, handoffPath), "utf8"), handoffBytes);
        assert.equal(readFileSync(join(path, executePath), "utf8"), expectedExecute);
        assert.equal(readFileSync(join(path, optionalPath), "utf8"), optionalBytes);
        assert.equal(readFileSync(join(path, discoverablePath), "utf8"), discoverableBytes);
        for (const excluded of excludedPaths) assert.equal(existsSync(join(path, excluded)), false, excluded);
        for (const absent of ["implement-task", "implement-task-prep", "conversation-after-handoff"]) {
          assert.equal(existsSync(join(path, ".prime-claw/workflows", `${absent}.md`)), false,
            "absent optional primary workflows are not Episode prerequisites");
        }
        assert.equal(git(path, "rev-parse", "HEAD"), record.baseRef);
        assert.equal(readFileSync(join(path, "code.txt"), "utf8"), "code baseline\n");
      };
      const publishSession = (path) => {
        session = { sessionId: "policy-episode", activeSessionId: "policy-route",
          sessionFile: join(dir, "episode.jsonl"), cwd: path };
        writeFileSync(session.sessionFile, JSON.stringify({ type: "session", id: session.sessionId, cwd: path }) + "\n");
        return session;
      };
      const assertAssignment = (path, prompt) => {
        assertPrepared(path);
        assert.ok(prompt.includes(`\n${expectedExecute}\n</skill>`), "initial execute contains the complete Episode policy");
        assert.ok(prompt.includes(`location="${join(path, executePath)}"`));
        assert.ok(prompt.includes(`\n${taskId}\n</operator-episode-task>`));
        if (executeSource === "tracked") assert.ok(!prompt.includes("Primary-only custom execute ending."));
        assignment = prompt;
        events.push("assignment");
      };
      const publisher = {
        async createFresh(options) {
          assert.equal(engine, "local");
          assertPrepared(options.worktree);
          events.push("session");
          const published = publishSession(options.worktree);
          await options.onAllocated?.(published);
          return published;
        },
        async deliverExecute(route, prompt) {
          assert.equal(route, "policy-route");
          assertAssignment(session.cwd, prompt);
        },
        async list() { return session ? [session] : []; },
        close() {},
      };
      const orca = {
        async listReadySetups() { return [setup]; },
        async createWorktree(options) {
          assert.equal(engine, "orca");
          const path = join(dir, options.name);
          const branch = "episode/orca-policy";
          git(root, "worktree", "add", "-qb", branch, path, options.baseRef);
          worktree = { id: "policy-worktree", identity: "policy-worktree-identity", path, branch,
            head: git(path, "rev-parse", "HEAD"), projectSetupId: setup.id };
          return worktree;
        },
        async createLaunchAutomation(options) {
          assert.equal(options.worktreeId, worktree.id);
          assertAssignment(worktree.path, options.prompt);
          return "policy-automation";
        },
        async runAutomation(id) {
          assert.equal(id, "policy-automation");
          publishSession(worktree.path);
          events.push("session");
          return "policy-run";
        },
        async removeAutomation() {},
        async listTerminals() { return session ? [{ handle: "policy-terminal", connected: true, writable: true,
          agentIdentity: "prime-agent", worktreeId: worktree.id, worktreePath: worktree.path,
          tabId: "policy-tab", leafId: "policy-leaf", visible: true }] : []; },
        async readTerminalScreen() { return { source: "screen", text: "← manage model" }; },
      };
      const result = await createTaskEpisode(taskId, "policy-provisioning", ctx, {
        ownership, publisher, orca, admissionRunner: new FixtureRunner(),
        reservationOperationId: "policy-operation-1234", bindingAttempts: 1,
        wait: async () => assert.fail("fixture must bind immediately"),
      }, { engine, ...(engine === "orca" ? { projectSetupId: setup.id } : {}) });
      assert.equal(result.status, "active");
      assert.equal(result.reused, false);
      assert.equal(result.engine, engine);
      assert.equal(result.episodeId, "policy-episode");
      assert.equal(result.baseRef, git(root, "rev-parse", "HEAD"));
      assert.equal(view(root, taskId).status, "In Progress");
      assert.deepEqual(events, engine === "local" ? ["session", "assignment"] : ["assignment", "session"]);
      assert.ok(assignment);
      assertPrepared(result.worktree);
      assert.equal(readFileSync(join(root, executePath), "utf8"), primaryExecute);
      assert.equal(git(root, "diff", "--cached", "--binary"), indexBefore);
      for (const path of excludedPaths) assert.equal(readFileSync(join(root, path), "utf8"), `Private or global-only fixture: ${path}\n`);

      // Ordinary canonical policy loading remains Episode-local after creation;
      // neither later primary changes nor missing primary policy can replace it.
      rmSync(join(root, handoffPath));
      rmSync(join(root, executePath));
      for (const [name, path, bytes] of [["handoff", handoffPath, handoffBytes], ["execute", executePath, expectedExecute]]) {
        const prompt = canonicalWorkflowPrompt(result.worktree, name, {
          location: { tag: "operator-episode-task", value: taskId }, ownerSessionId: owner,
        });
        assert.ok(prompt?.includes(`location="${join(result.worktree, path)}"`));
        assert.ok(prompt.includes(`\n${bytes}\n</skill>`), `${name} must load the complete Episode snapshot`);
        assert.equal(canonicalWorkflowPrompt(root, name), null, "primary policy is unavailable at handoff time");
      }
    });
  }
}

test("task Episode refuses an unusable policy source before allocating a local session", async (t) => {
  if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
  const { dir, root, taskId, taskPath } = branchLocalCreationFixture(t);
  git(root, "add", "--", taskPath);
  git(root, "commit", "-qm", "plan unusable policy fixture");
  appendFileSync(resolve(root, git(root, "rev-parse", "--git-path", "info/exclude")), "\n/.prime-claw/\n");
  mkdirSync(join(root, ".prime-claw/workflows/handoff.md"), { recursive: true });
  let record;
  const ownership = {
    read() { return record ?? null; },
    write(_root, value) { record = structuredClone(value); },
  };
  const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
    getSessionId: () => "unusable-policy-owner", getSessionFile: () => join(dir, "owner.jsonl"),
    getHeader: () => ({ rlmDepth: 0 }),
  } };
  await assert.rejects(createTaskEpisode(taskId, "unusable-policy", ctx, {
    ownership, admissionRunner: new FixtureRunner(), reservationOperationId: "unusable-policy-operation",
    publisher: {
      async createFresh() { assert.fail("unusable policy must fail before session allocation"); },
      async deliverExecute() { assert.fail("unusable policy must not receive an assignment"); },
      close() {},
    },
  }, { engine: "local" }), /Episode project policy is not a regular file: \.prime-claw\/workflows\/handoff\.md/);
  assert.equal(record.status, "uncertain");
  assert.equal(existsSync(record.worktree), true, "failed preparation retains the allocated worktree");
  assert.equal(git(record.worktree, "rev-parse", "HEAD"), record.baseRef);
  assert.equal(record.episodeId, undefined);
  assert.equal(view(root, taskId).status, "In Progress", "failure does not invent a rollback");
});

function registerBranchLocalCreate(root, dir, publisher) {
  const owner = "branch-local-owner";
  const ownerFile = join(dir, "owner.jsonl");
  writeFileSync(ownerFile, JSON.stringify({ type: "session", id: owner, cwd: root }) + "\n");
  const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
    getSessionId: () => owner, getSessionFile: () => ownerFile, getHeader: () => ({ rlmDepth: 0 }),
  } };
  const tools = new Map();
  createReviewedPlanExtension({ publisher, async placementResolver() { return { engine: "local" }; } })({
    registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {},
    sendUserMessage() { assert.fail("no extra assignment"); },
  });
  const create = tools.get("create_task_episode");
  return { owner, execute: (id, params) => create.execute(id, params, undefined, undefined, ctx) };
}

// The fixture's small YAML header is in the first chunk. Hash the markdown body
// byte for byte without keeping the oversized native fields in the test process.
async function branchLocalTicketBody(path) {
  let status;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    if (status === undefined) {
      const end = chunk.indexOf("\n---\n", 4);
      assert.ok(end > 0, "fixture frontmatter must fit in the first chunk");
      status = chunk.subarray(0, end).toString("utf8").match(/^status: (.+)$/m)?.[1];
      assert.ok(status, "fixture frontmatter must include status");
      hash.update(chunk.subarray(end + 5));
    } else {
      hash.update(chunk);
    }
  }
  return { status, digest: hash.digest("hex") };
}

test("registered branch-local Backlog create observes live status after one immutable assignment and recovers the same operation", async (t) => {
  if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
  const { dir, root, taskId, taskPath, description } = branchLocalCreationFixture(t);
  const remote = join(dir, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  const finalNote = "End of oversized branch-local evidence";
  const noteChunk = "Branch-local native note. ".repeat(2200).trimEnd();
  for (let index = 0; index < 20; index += 1) {
    execFileSync(BACKLOG, ["task", "edit", "--append-notes", `${noteChunk}\nchunk ${index}\n${index === 19 ? finalNote : ""}`,
      "--plain", "--", taskId], { cwd: root, stdio: "ignore" });
  }
  const native = spawn(BACKLOG, ["task", "view", "--json", "--", taskId], {
    cwd: root, stdio: ["ignore", "pipe", "inherit"],
  });
  const nativeClosed = once(native, "close");
  let nativeBytes = 0;
  native.stdout.on("data", (chunk) => { nativeBytes += chunk.length; });
  assert.deepEqual(await nativeClosed, [0, null]);
  assert.ok(nativeBytes > 1024 * 1024, "native stdout must exceed Node's default sync buffer");
  const plannedTicket = await branchLocalTicketBody(join(root, taskPath));
  assert.equal(plannedTicket.status, "In Planning");
  git(root, "--literal-pathspecs", "add", "--", taskPath);
  git(root, "--literal-pathspecs", "commit", "-qm", "plan branch-local task", "--only", "--", taskPath);
  const plannedHead = git(root, "rev-parse", "HEAD");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-qu", "origin", "main");
  writeFileSync(join(root, "code.txt"), "staged unrelated change\n");
  git(root, "add", "--", "code.txt");
  const stagedBefore = git(root, "diff", "--cached", "--binary");

  const calls = [];
  let session, executePrompt, statusCommit, liveHead;
  const publisher = {
    async createFresh(options) {
      calls.push(["create", options.worktree]);
      const reservation = readEpisodeOwnership(root, owner);
      assert.equal(git(options.worktree, "rev-parse", "HEAD"), reservation.baseRef);
      assert.deepEqual(await branchLocalTicketBody(join(options.worktree, taskPath)), {
        status: "In Progress", digest: plannedTicket.digest,
      });
      const identity = { sessionId: "branch-local-episode", sessionFile: join(dir, "episode.jsonl") };
      writeFileSync(identity.sessionFile, JSON.stringify({ type: "session", id: identity.sessionId, cwd: options.worktree }) + "\n");
      await options.onAllocated?.(identity);
      session = { ...identity, cwd: options.worktree, activeSessionId: "branch-local-route" };
      return session;
    },
    async deliverExecute(route, prompt) {
      calls.push(["execute", route]);
      executePrompt = prompt;
      statusCommit = git(root, "rev-parse", "HEAD");
      assert.equal(git(session.cwd, "rev-parse", "HEAD"), statusCommit);
      execFileSync(BACKLOG, ["task", "edit", "--status", "Blocked", "--plain", "--", taskId], {
        cwd: root, stdio: "ignore",
      });
      git(root, "--literal-pathspecs", "commit", "-qm", "advance live task during execute send", "--only", "--", taskPath);
      liveHead = git(root, "rev-parse", "HEAD");
    },
    async list() { return [session]; },
    close() {},
  };
  const { owner, execute } = registerBranchLocalCreate(root, dir, publisher);
  const created = await execute("registered-branch-local-create", { taskId });
  assert.ok(!created.isError, created.details.error);
  const result = created.details;
  assert.equal(git(root, "rev-parse", `${statusCommit}^`), plannedHead);
  assert.equal(git(root, "rev-parse", `${liveHead}^`), statusCommit);
  assert.deepEqual(commitPaths(root, statusCommit), [taskPath]);
  assert.equal(git(remote, "rev-parse", "refs/heads/main"), statusCommit);
  assert.equal(result.baseRef, statusCommit);
  assert.equal(result.head, statusCommit);
  assert.equal(result.status, "active");
  assert.equal(result.reused, false);
  assert.equal(git(result.worktree, "show", "HEAD:code.txt"), "code baseline");
  assert.equal(git(root, "diff", "--cached", "--binary"), stagedBefore);
  assert.deepEqual(result.currentTask, { id: taskId, path: taskPath, status: "Blocked" });
  assert.ok(!Object.hasOwn(result, "taskObservationFailure"));
  assert.equal(git(result.worktree, "rev-parse", "HEAD"), statusCommit);
  assert.deepEqual(await branchLocalTicketBody(join(result.worktree, taskPath)), {
    status: "In Progress", digest: plannedTicket.digest,
  }, "description, plan, and all native notes must survive admission unchanged");
  const active = readEpisodeOwnership(root, owner);
  assert.equal(active.baseRef, statusCommit);
  for (const record of [result, active]) {
    assert.ok(!Object.hasOwn(record, "providerRevision"));
    assert.ok(!Object.hasOwn(record, "taskEvidence"));
  }

  const recovered = await execute("registered-branch-local-recovery", { taskId, operationId: result.operationId });
  assert.ok(!recovered.isError, recovered.details.error);
  assert.equal(recovered.details.reused, true);
  for (const field of ["operationId", "worktree", "branch", "baseRef", "head", "episodeId", "episodeActiveSessionId"]) {
    assert.equal(recovered.details[field], result[field], field);
  }
  assert.deepEqual(readEpisodeOwnership(root, owner), active);
  assert.equal(git(root, "rev-parse", "HEAD"), liveHead);
  assert.deepEqual(calls, [["create", result.worktree], ["execute", "branch-local-route"]]);
  const observation = executePrompt.match(/\n<provider-task-observation>\n([^\n]+)\n<\/provider-task-observation>\n$/);
  assert.ok(observation, "initial execute gets exact committed task evidence");
  assert.deepEqual(JSON.parse(observation[1]), { currentTaskEvidence: {
    kind: "backlog-git",
    repository: { topology: "branch-local", identity: createHash("sha256").update(`local:${realpathSync(join(root, ".git"))}`).digest("hex") },
    commit: statusCommit,
    path: taskPath,
  } });
  assert.ok(!executePrompt.includes(description) && !executePrompt.includes(finalNote), "execute gets a compact reference rather than the task body");
});

test("registered branch-local Backlog create reports path drift without losing the active Episode", async (t) => {
  if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
  const { dir, root, taskId, taskPath } = branchLocalCreationFixture(t);
  git(root, "--literal-pathspecs", "add", "--", taskPath);
  git(root, "--literal-pathspecs", "commit", "-qm", "plan branch-local task", "--only", "--", taskPath);
  const movedPath = join(dirname(taskPath), `${taskId.toLowerCase()} - Moved ticket.md`);
  const calls = [];
  let session, assignmentBase;
  const { owner, execute } = registerBranchLocalCreate(root, dir, {
    async createFresh(options) {
      calls.push("create");
      const identity = { sessionId: "path-drift-episode", sessionFile: join(dir, "episode.jsonl") };
      writeFileSync(identity.sessionFile, JSON.stringify({ type: "session", id: identity.sessionId, cwd: options.worktree }) + "\n");
      await options.onAllocated?.(identity);
      session = { ...identity, cwd: options.worktree, activeSessionId: "path-drift-route" };
      return session;
    },
    async deliverExecute(route) {
      calls.push(route);
      assignmentBase = git(root, "rev-parse", "HEAD");
      git(root, "--literal-pathspecs", "mv", "--", taskPath, movedPath);
      git(root, "--literal-pathspecs", "commit", "-qm", "move live task during execute send", "--only", "--", taskPath, movedPath);
    },
    async list() { return [session]; },
    close() {},
  });

  const created = await execute("registered-branch-local-path-drift", { taskId });
  assert.ok(!created.isError, created.details.error);
  const result = created.details;
  assert.equal(view(root, taskId).path, movedPath, "native Backlog must still resolve the same ID at the new path");
  assert.equal(result.taskObservationFailure, "path-mismatch");
  assert.ok(!Object.hasOwn(result, "currentTask"));
  const active = readEpisodeOwnership(root, owner);
  assert.equal(active.status, "active");
  assert.equal(active.operationId, result.operationId);
  assert.equal(active.baseRef, assignmentBase);
  assert.equal(result.baseRef, assignmentBase);
  assert.equal(git(result.worktree, "rev-parse", "HEAD"), assignmentBase);
  assert.deepEqual(calls, ["create", "path-drift-route"]);
});

test("registered branch-local Backlog create rejects a staged ticket missing from the code commit", async (t) => {
  if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
  const { dir, root, taskId, taskPath } = branchLocalCreationFixture(t);
  git(root, "--literal-pathspecs", "add", "--", taskPath);
  const baseline = git(root, "rev-parse", "HEAD");
  const indexBefore = git(root, "diff", "--cached", "--binary");
  const worktreesBefore = git(root, "worktree", "list", "--porcelain");
  const { owner, execute } = registerBranchLocalCreate(root, dir, {
    async createFresh() { assert.fail("no session allocation without committed evidence"); },
    async deliverExecute() { assert.fail("no execute without committed evidence"); },
    close() {},
  });
  const result = await execute("registered-branch-local-missing-evidence", { taskId });
  assert.equal(result.isError, true);
  assert.match(result.details.error, /Backlog evidence path is not an exact regular ticket blob/);
  assert.equal(view(root, taskId).status, "In Planning");
  assert.equal(git(root, "rev-parse", "HEAD"), baseline);
  assert.equal(git(root, "diff", "--cached", "--binary"), indexBefore);
  assert.equal(git(root, "worktree", "list", "--porcelain"), worktreesBefore);
  assert.equal(readEpisodeOwnership(root, owner), null);
});

test("independent Backlog admission preserves unrelated dirty work and an unpublished feature code base with separate task history", async (t) => {
  if (!existsSync(BACKLOG)) { t.skip("managed backlog executable unavailable"); return; }
  usePinnedBacklogOnPath(t);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-independent-admission-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "repo");
  const remote = join(dir, "remote.git");
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  execFileSync("git", ["init", "-q", "--bare", remote]);
  git(root, "config", "user.name", "Prime Claw Test");
  git(root, "config", "user.email", "prime-claw@example.invalid");
  mkdirSync(join(root, ".agents", "skills", "execute"), { recursive: true });
  mkdirSync(join(root, ".prime-claw", "workflows"), { recursive: true });
  copyFileSync(join(ROOT, ".agents", "skills", "execute", "SKILL.md"), join(root, ".agents", "skills", "execute", "SKILL.md"));
  copyFileSync(join(ROOT, ".prime-claw", "workflows", "handoff.md"), join(root, ".prime-claw", "workflows", "handoff.md"));
  writeFileSync(join(root, "code.txt"), "code\n");
  git(root, "add", ".agents/skills/execute/SKILL.md", ".prime-claw/workflows/handoff.md", "code.txt");
  git(root, "commit", "-qm", "code baseline");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-qu", "origin", "main");
  const runner = new FixtureRunner();
  const prepared = prepareTaskHistoryWorkspace({ primaryRoot: root, runner });
  assert.equal(prepared.status, "prepared");
  git(prepared.storeDir, "config", "user.name", "Prime Claw Test");
  git(prepared.storeDir, "config", "user.email", "prime-claw@example.invalid");
  const created = execFileSync(BACKLOG, [
    "task", "create", "Independent admission", "--status", "In Planning",
    "--description", "Keep task history separate from code",
    "--plan", "1. Prepare the nested task checkout.\n2. Start execute from the clean code head.", "--plain",
  ], { cwd: root, encoding: "utf8" });
  assert.match(created, /created/i);
  const listed = JSON.parse(execFileSync(BACKLOG, ["task", "list", "--json"], { cwd: root, encoding: "utf8" }));
  const taskId = listed.tasks?.[0]?.id;
  assert.ok(taskId);
  const task = view(root, taskId);
  git(prepared.storeDir, "add", ".");
  git(prepared.storeDir, "commit", "-qm", "plan independent task");
  git(prepared.storeDir, "push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
  const plannedTaskHead = git(prepared.storeDir, "rev-parse", "HEAD");
  git(root, "add", ".gitignore");
  git(root, "commit", "-qm", "ignore independent task store");
  git(root, "push", "-q");
  const mainHead = git(root, "rev-parse", "main");
  const integrationBranch = "feature/stack";
  git(root, "checkout", "-qb", integrationBranch);
  git(root, "push", "-qu", "origin", integrationBranch);
  writeFileSync(join(root, "local-base.txt"), "intentional unpublished code base\n");
  git(root, "add", "local-base.txt");
  git(root, "commit", "-qm", "selected local code base");
  const codeHead = git(root, "rev-parse", "HEAD");
  assert.notEqual(git(root, "rev-parse", "@{upstream}"), codeHead);
  writeFileSync(join(root, "code.txt"), "staged unrelated code\n");
  git(root, "add", "code.txt");
  writeFileSync(join(root, "code.txt"), "unstaged unrelated code\n");
  writeFileSync(join(root, "untracked-code.txt"), "untracked code\n");
  writeFileSync(join(prepared.storeDir, "admission-other.txt"), "staged unrelated ticket bytes\n");
  git(prepared.storeDir, "add", "admission-other.txt");
  writeFileSync(join(prepared.storeDir, "admission-other.txt"), "unstaged unrelated ticket bytes\n");
  writeFileSync(join(prepared.storeDir, "untracked-admission.txt"), "untracked task bytes\n");
  const unrelatedBefore = [git(root, "status", "--porcelain"), git(root, "diff", "--cached", "--binary"),
    git(prepared.storeDir, "diff", "--cached", "--binary"), readFileSync(join(prepared.storeDir, "admission-other.txt")),
    readFileSync(join(root, "code.txt")), readFileSync(join(root, "untracked-code.txt")), readFileSync(join(prepared.storeDir, "untracked-admission.txt"))];
  const records = new Map();
  const ownership = {
    read(_root, owner) { return owner ? records.get(owner) ?? null : [...records.values()][0] ?? null; },
    write(_root, record) { records.set(record.ownerSessionId, record); },
  };
  let preSessionView = null;
  let allocations = 0;
  let delivered = 0;
  let deliveredExecutePrompt = "";
  const publisher = {
    async createFresh(options) {
      allocations += 1;
      const reserved = records.get("independent-owner");
      assert.equal(reserved.integrationBranch, integrationBranch);
      assert.equal(reserved.baseRef, codeHead);
      assert.equal(git(options.worktree, "rev-parse", "HEAD"), codeHead);
      assert.notEqual(realpathSync(options.worktree), root);
      assert.ok(existsSync(join(options.worktree, ".backlog", ".git")), "nested task checkout exists before session allocation");
      preSessionView = view(options.worktree, taskId);
      const identity = { sessionId: "independent-episode", sessionFile: join(dir, "independent-episode.jsonl") };
      writeFileSync(identity.sessionFile, JSON.stringify({ type: "session", id: identity.sessionId, cwd: options.worktree }) + "\n");
      await options.onAllocated?.(identity);
      return { ...identity, activeSessionId: "independent-route" };
    },
    async deliverExecute(_route, prompt) { delivered += 1; deliveredExecutePrompt = prompt; },
    close() {},
  };
  const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
    getSessionId: () => "independent-owner", getSessionFile: () => join(dir, "owner.jsonl"), getHeader: () => ({ rlmDepth: 0 }),
  } };
  const taskResolver = (cwd, id) => resolveBacklogTask(cwd, id, runner);
  let preparationCalls = 0;
  let interleavedAdvance = null;
  let reservedProviderRevision = "";
  let reservedTaskEvidence = null;
  const prepareEpisodeTaskHistory = (input) => {
    preparationCalls += 1;
    if (preparationCalls === 1) return (async () => {
      const reserved = records.get("independent-owner");
      reservedProviderRevision = reserved.providerRevision;
      reservedTaskEvidence = structuredClone(reserved.taskEvidence);
      interleavedAdvance = await publishTaskHistoryMutation({
        primaryRoot: root, targetWorktree: root, taskId,
        edits: [{ option: "--append-notes", value: "compatible pre-session observation marker" }],
        runner,
      });
      assert.equal(interleavedAdvance.status, "published");
      return prepareEpisodeTaskHistoryWorkspace(input);
    })();
    return prepareEpisodeTaskHistoryWorkspace(input);
  };
  const result = await createTaskEpisode(taskId, "independent-call", ctx, {
    admissionGit: new CliTaskEpisodeAdmissionGit(), admissionRunner: runner, taskResolver,
    prepareEpisodeTaskHistory, ownership, publisher,
    reservationOperationId: "independent-operation", now: () => "2026-10-26T20:00:00.000Z",
  }, { engine: "local" });
  const publishedTaskHead = git(prepared.storeDir, "rev-parse", "HEAD");
  assert.notEqual(publishedTaskHead, plannedTaskHead);
  assert.equal(git(root, "rev-parse", "HEAD"), codeHead);
  assert.deepEqual([git(root, "status", "--porcelain"), git(root, "diff", "--cached", "--binary"),
    git(prepared.storeDir, "diff", "--cached", "--binary"), readFileSync(join(prepared.storeDir, "admission-other.txt")),
    readFileSync(join(root, "code.txt")), readFileSync(join(root, "untracked-code.txt")), readFileSync(join(prepared.storeDir, "untracked-admission.txt"))], unrelatedBefore);
  assert.equal(result.baseRef, codeHead);
  assert.equal(result.head, codeHead);
  assert.equal(result.integrationBranch, integrationBranch);
  assert.equal(records.get("independent-owner").integrationBranch, integrationBranch);
  assert.equal(git(root, "branch", "--show-current"), integrationBranch);
  assert.equal(git(root, "rev-parse", "main"), mainHead);
  assert.notEqual(git(root, "rev-parse", "@{upstream}"), codeHead);
  assert.equal(allocations, 1);
  assert.notEqual(result.branch, integrationBranch);
  assert.equal(git(result.worktree, "branch", "--show-current"), result.branch);
  assert.deepEqual(readFileSync(join(result.worktree, "code.txt")), execFileSync("git", ["show", `${codeHead}:code.txt`], { cwd: root }));
  assert.equal(result.providerRevision, publishedTaskHead);
  assert.equal(result.providerRevision, interleavedAdvance.publishedHead);
  assert.deepEqual(result.currentTask, { id: taskId, path: task.path, status: "In Progress" });
  assert.equal(result.taskEvidence.kind, "backlog-git");
  assert.equal(result.taskEvidence.repository.topology, "independent");
  assert.equal(result.taskEvidence.commit, publishedTaskHead);
  assert.equal(result.taskEvidence.path, task.path.replace(/^\.backlog\//, ""));
  assert.equal(reservedTaskEvidence.kind, "backlog-git");
  assert.equal(reservedTaskEvidence.commit, reservedProviderRevision);
  assert.equal(reservedTaskEvidence.path, result.taskEvidence.path);
  assert.deepEqual(reservedTaskEvidence.repository, result.taskEvidence.repository);
  assert.deepEqual(records.get("independent-owner").taskEvidence, result.taskEvidence);
  assert.match(preSessionView.implementationNotes, /compatible pre-session observation marker/);
  assert.equal(preSessionView.id, taskId);
  assert.equal(preSessionView.status, "In Progress");
  assert.equal(delivered, 1);
  assert.equal(result.taskId, taskId);
  assert.equal(result.episodeId, "independent-episode");
  assert.equal(result.episodeActiveSessionId, "independent-route");
  assert.equal(preparationCalls, 1, "pre-session task context uses one preparation, not a paired stable-head approval");
  assert.match(deliveredExecutePrompt, /<provider-task-observation>/);
  assert.ok(deliveredExecutePrompt.includes(JSON.stringify(reservedTaskEvidence)));
  assert.ok(deliveredExecutePrompt.includes(JSON.stringify(result.taskEvidence)));
  assert.match(deliveredExecutePrompt, new RegExp(reservedProviderRevision));
  assert.match(deliveredExecutePrompt, new RegExp(interleavedAdvance.publishedHead));
  assert.doesNotMatch(deliveredExecutePrompt, /records observations, not semantic acceptance or a new authority/);
  assert.equal(git(result.worktree, "rev-parse", "HEAD"), codeHead);
  assert.equal(git(join(result.worktree, ".backlog"), "rev-parse", "HEAD"), publishedTaskHead);
  assert.notEqual(realpathSync(join(root, ".backlog", ".git")), realpathSync(join(result.worktree, ".backlog", ".git")));

  git(join(result.worktree, ".backlog"), "config", "user.name", "Prime Claw Test");
  git(join(result.worktree, ".backlog"), "config", "user.email", "prime-claw@example.invalid");
  const changedTask = await publishTaskHistoryMutation({
    primaryRoot: root,
    targetWorktree: result.worktree,
    taskId,
    edits: [{ option: "--append-notes", value: "accepted handoff advance" }],
    runner,
  });
  assert.equal(changedTask.status, "published");
  let handoffs = 0;
  let activeRoute = "independent-route";
  const session = () => ({
    sessionId: "independent-episode", activeSessionId: activeRoute,
    sessionFile: join(dir, "independent-episode.jsonl"), cwd: result.worktree,
    isSessionActive: false, isStreaming: false, isCompacting: false, queuedCount: 0,
  });
  publisher.list = async () => [session()];
  publisher.reopen = async () => {
    activeRoute = "independent-reopened-route";
    return { sessionId: "independent-episode", sessionFile: join(dir, "independent-episode.jsonl"), activeSessionId: activeRoute };
  };
  publisher.getState = async () => ({
    ...session(), isBashRunning: false, isRunningTools: false, hasRunningRlmChildren: false,
    unfinishedActionCount: 0, sessionActions: { queuedCount: 0, steering: [], followUps: [], active: null },
  });
  let deliveredHandoff = "";
  let deliveredContinuation = "";
  publisher.deliverHandoff = async (_route, handoff, execute, onHandoffAdmitted) => {
    handoffs += 1;
    deliveredHandoff = handoff;
    deliveredContinuation = execute;
    await onHandoffAdmitted?.();
  };
  const nativeEntries = [];
  writeFileSync(ctx.sessionManager.getSessionFile(), JSON.stringify({ type: "session", id: "independent-owner", cwd: root }) + "\n");
  ctx.sessionManager.getLeafEntry = () => nativeEntries.at(-1);
  ctx.sessionManager.getEntry = (id) => nativeEntries.find((entry) => entry.id === id);
  const handoffDependencies = {
    appendEntry(customType, data) {
      const entry = { type: "custom", id: `observation-${nativeEntries.length}`, parentId: nativeEntries.at(-1)?.id ?? null,
        timestamp: "2026-10-26T20:01:00.000Z", customType, data };
      nativeEntries.push(entry);
      appendFileSync(ctx.sessionManager.getSessionFile(), JSON.stringify(entry) + "\n");
    },
    admissionRunner: runner, taskRunner: runner, taskResolver, ownership, publisher,
    prepareEpisodeTaskHistory,
    now: () => "2026-10-26T20:01:00.000Z",
  };
  const beforeHandoff = structuredClone(records.get("independent-owner"));
  writeFileSync(join(prepared.storeDir, "unrelated-primary.txt"), "staged primary task bytes\n");
  git(prepared.storeDir, "add", "unrelated-primary.txt");
  writeFileSync(join(prepared.storeDir, "unrelated-primary.txt"), "unstaged primary task bytes\n");
  writeFileSync(join(prepared.storeDir, "untracked-primary.txt"), "untracked primary task bytes\n");
  const primaryBeforeHandoff = [
    git(prepared.storeDir, "rev-parse", "HEAD"),
    git(prepared.storeDir, "diff", "--cached", "--binary"),
    readFileSync(join(prepared.storeDir, "unrelated-primary.txt")),
    readFileSync(join(prepared.storeDir, "untracked-primary.txt")),
    readFileSync(join(root, task.path)),
  ];
  assert.notEqual(primaryBeforeHandoff[0], changedTask.publishedHead, "primary task checkout is intentionally stale");
  writeFileSync(join(result.worktree, "unrelated-code.txt"), "staged Episode code\n");
  git(result.worktree, "add", "unrelated-code.txt");
  writeFileSync(join(result.worktree, "unrelated-code.txt"), "unstaged Episode code\n");
  writeFileSync(join(result.worktree, "untracked-code.txt"), "untracked Episode code\n");
  const codeBeforeHandoff = [git(result.worktree, "diff", "--cached", "--binary"),
    readFileSync(join(result.worktree, "unrelated-code.txt")), readFileSync(join(result.worktree, "untracked-code.txt"))];
  const continued = await handoffTaskEpisode(taskId, "continue accepted work", ctx, handoffDependencies);
  assert.deepEqual([git(result.worktree, "diff", "--cached", "--binary"),
    readFileSync(join(result.worktree, "unrelated-code.txt")), readFileSync(join(result.worktree, "untracked-code.txt"))], codeBeforeHandoff);
  assert.deepEqual([
    git(prepared.storeDir, "rev-parse", "HEAD"),
    git(prepared.storeDir, "diff", "--cached", "--binary"),
    readFileSync(join(prepared.storeDir, "unrelated-primary.txt")),
    readFileSync(join(prepared.storeDir, "untracked-primary.txt")),
    readFileSync(join(root, task.path)),
  ], primaryBeforeHandoff, "handoff does not synchronize or absorb the mutable primary task checkout");
  assert.equal(continued.admitted, true);
  assert.equal(handoffs, 1);
  assert.equal(preparationCalls, 2, "handoff adds one preparation, not paired stability proofs");
  const advancedOwner = records.get("independent-owner");
  assert.equal(advancedOwner.providerRevision, changedTask.publishedHead);
  assert.equal(advancedOwner.integrationBranch, integrationBranch);
  assert.equal(advancedOwner.baseRef, codeHead);
  assert.equal(advancedOwner.taskEvidence.kind, "backlog-git");
  assert.equal(advancedOwner.taskEvidence.commit, changedTask.publishedHead);
  assert.match(git(join(result.worktree, ".backlog"), "show", `${advancedOwner.taskEvidence.commit}:${advancedOwner.taskEvidence.path}`),
    /accepted handoff advance/);
  for (const prompt of [deliveredHandoff, deliveredContinuation]) {
    assert.equal(prompt.includes(JSON.stringify(beforeHandoff.taskEvidence)), false);
    assert.equal(prompt.includes(JSON.stringify(advancedOwner.taskEvidence)), false);
    const reference = JSON.parse(prompt.match(/(?:^|\n)<task-handoff-observation-reference>\r?\n([\s\S]*?)\r?\n<\/task-handoff-observation-reference>/)[1]);
    assert.deepEqual(reference, continued.observationReference);
    const observation = ctx.sessionManager.getEntry(reference.entryId).data.providerTaskObservation;
    assert.deepEqual(observation.previousTaskEvidence, beforeHandoff.taskEvidence);
    assert.deepEqual(observation.currentTaskEvidence, advancedOwner.taskEvidence);
    assert.equal(observation.episodeCodeHead, codeHead);
    assert.match(observation.episodeCode.status.stdout, /unrelated-code.txt/);
    assert.notEqual(observation.episodeUpstream.status, 0, "missing upstream is an observation, not coded eligibility");
  }
  git(result.worktree, "push", "-qu", "origin", result.branch);
  activeRoute = undefined;
  const reopened = await handoffTaskEpisode(taskId, "continue after durable route refresh", ctx, handoffDependencies);
  assert.equal(reopened.admitted, true);
  assert.equal(reopened.episodeActiveSessionId, "independent-reopened-route");
  assert.equal(handoffs, 2);
  assert.equal(records.get("independent-owner").episodeActiveSessionId, "independent-reopened-route");
  // The primary author explicitly synchronizes its own checkout before its next edit.
  git(prepared.storeDir, "fetch", "-q", "origin", TASK_HISTORY_REF);
  git(prepared.storeDir, "merge", "--ff-only", "FETCH_HEAD");
  const primaryAdvance = await publishTaskHistoryMutation({
    primaryRoot: root, targetWorktree: root, taskId,
    edits: [{ option: "--append-notes", value: "ordinary primary advance" }], runner,
  });
  assert.equal(primaryAdvance.status, "published");
  const afterPrimaryAdvance = await handoffTaskEpisode(taskId, "continue after primary task advance", ctx, handoffDependencies);
  assert.equal(afterPrimaryAdvance.admitted, true);
  assert.equal(handoffs, 3);
  assert.equal(git(join(result.worktree, ".backlog"), "rev-parse", "HEAD"), primaryAdvance.publishedHead);
  assert.equal(records.get("independent-owner").providerRevision, primaryAdvance.publishedHead);

  execFileSync(BACKLOG, [
    "task", "create", "Independent blocked recovery", "--status", "In Planning",
    "--description", "Prove failure publication on the task DAG",
    "--plan", "1. Reserve independent task evidence.\n2. Publish Blocked after allocation failure.", "--plain",
  ], { cwd: root, encoding: "utf8" });
  const tasksAfterCreate = JSON.parse(execFileSync(BACKLOG, ["task", "list", "--json"], { cwd: root, encoding: "utf8" })).tasks;
  const secondTaskId = tasksAfterCreate.find((entry) => entry.id !== taskId)?.id;
  assert.ok(secondTaskId);
  const secondTask = view(root, secondTaskId);
  assert.equal(secondTask.status, "In Planning");
  git(prepared.storeDir, "--literal-pathspecs", "add", "--", secondTask.path.replace(/^\.backlog\//, ""));
  git(prepared.storeDir, "--literal-pathspecs", "commit", "--only", "-qm", "plan independent blocked task", "--", secondTask.path.replace(/^\.backlog\//, ""));
  git(prepared.storeDir, "push", "-q", "origin", `HEAD:${TASK_HISTORY_REF}`);
  const ctx2 = { ...ctx, sessionManager: {
    getSessionId: () => "independent-owner-2", getSessionFile: () => join(dir, "owner-2.jsonl"), getHeader: () => ({ rlmDepth: 0 }),
  } };
  await assert.rejects(
    createTaskEpisode(secondTaskId, "independent-blocked-call", ctx2, {
      admissionGit: new CliTaskEpisodeAdmissionGit(), admissionRunner: runner, taskResolver,
      ownership, reservationOperationId: "independent-operation-2", now: () => "2026-10-26T20:02:00.000Z",
      allocateTaskEpisode: async () => { throw new Error("fixture allocation failure"); },
    }, { engine: "local" }),
    /Independent Backlog creation failed after task publication.*fixture allocation failure.*do not replay/,
  );
  assert.equal(view(root, secondTaskId).status, "In Progress");
  const retainedOwner = structuredClone(records.get("independent-owner-2"));
  const codeIndex = git(root, "diff", "--cached", "--binary");
  const taskIndex = git(prepared.storeDir, "diff", "--cached", "--binary");
  const blocked = await commitConversationTaskStatus({
    taskId: secondTaskId, projectRoot: root, taskPath: secondTask.path, status: "Blocked",
    message: "owner-requested blocker publication", note: "owner chose Blocked from factual failure evidence",
    runner, git: new CliTaskEpisodeAdmissionGit(), resolveTask: taskResolver,
  });
  assert.equal(blocked.taskHistory.status, "published");
  assert.deepEqual(records.get("independent-owner-2"), retainedOwner, "requested status publication never rewrites ownership");
  assert.equal(git(root, "diff", "--cached", "--binary"), codeIndex);
  assert.equal(git(prepared.storeDir, "diff", "--cached", "--binary"), taskIndex);
  const blockedOwner = records.get("independent-owner-2");
  assert.equal(blockedOwner.provider, "backlog");
  assert.equal(blockedOwner.integrationBranch, integrationBranch);
  assert.equal(blockedOwner.baseRef, codeHead);
  assert.notEqual(blockedOwner.providerRevision, git(prepared.storeDir, "rev-parse", "HEAD"));
  assert.equal(blockedOwner.taskEvidence.kind, "backlog-git");
  assert.equal(blockedOwner.taskEvidence.commit, blockedOwner.providerRevision);
  assert.equal(blockedOwner.taskEvidence.path, secondTask.path.replace(/^\.backlog\//, ""));
  assert.equal(view(root, secondTaskId).status, "Blocked");
  assert.equal(git(root, "rev-parse", "HEAD"), codeHead);
});

test("branch-local status safely commits a native view larger than 1 MiB without publishing", async (t) => {
  usePinnedBacklogOnPath(t);
  const f = fixture();
  t.after(() => rmSync(f.root, { recursive: true, force: true }));
  const { path, id } = f.task;
  for (let i = 0; i < 18; i++) {
    execFileSync(BACKLOG, ["task", "edit", id, "--append-notes", "Large native fixture text. ".repeat(2500), "--plain"],
      { cwd: f.root, stdio: "ignore" });
  }
  const output = spawnSync(BACKLOG, ["task", "view", "--json", "--", id], { cwd: f.root, maxBuffer: 4 * 1024 * 1024 });
  assert.equal(output.status, 0);
  assert.ok(output.stdout.length > 1024 * 1024);
  git(f.root, "add", "--", path);
  git(f.root, "commit", "-qm", "oversized fixture", "--only", "--", path);
  git(f.root, "add", "--", "unrelated.txt");
  const staged = git(f.root, "diff", "--cached", "--binary");
  const result = await commitConversationTaskStatus({ taskId: id, projectRoot: f.root, taskPath: path, status: "Blocked",
    message: "record branch-local blocker", note: "exact status marker", expectedProvider: "backlog",
    runner: new ProcessCommandRunner(), git: new CliTaskEpisodeAdmissionGit(),
    resolveTask() { assert.fail("buffered resolver must not run"); } });
  assert.equal(result.commit, git(f.root, "rev-parse", "HEAD"));
  assert.deepEqual(commitPaths(f.root, result.commit), [path]);
  assert.equal(git(f.root, "diff", "--cached", "--binary"), staged);
  assert.deepEqual(result.selection, { id, path, status: "Blocked" });
  assert.deepEqual(result.localTaskEvidence, { kind: "backlog-git", repository: { topology: "branch-local",
    identity: createHash("sha256").update(`local:${realpathSync(join(f.root, ".git"))}`).digest("hex") }, commit: result.commit, path });
  const blob = execFileSync("git", ["-C", f.root, "show", `${result.commit}:${path}`], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  assert.match(blob.slice(-4096), /exact status marker$/m);
  assert.ok(!Object.hasOwn(result, "publishedTaskEvidence"));
  assert.ok(JSON.stringify(result).length < 1024);
});

test("trusted task admission commits In Progress before reservation and allocation despite push failure", async () => {
  const f = fixture();
  let observed;
  const result = await createTaskEpisode("PRIMECLAW-1", "tool-call", f.ctx, {
    ...f.dependencies,
    allocateTaskEpisode: async (taskId) => {
      const reserved = f.record;
      observed = {
        taskId,
        status: view(f.root).status,
        reservationStatus: reserved.status,
        baseRef: reserved.baseRef,
        head: git(f.root, "rev-parse", "HEAD"),
        paths: commitPaths(f.root, reserved.baseRef),
      };
      const active = {
        ...reserved,
        status: "active",
        worktreeName: "prime-claw-primeclaw-1-episode-operation",
        worktree: join(f.root, "episode-worktree"),
        branch: "episode/primeclaw-1-operation",
        head: reserved.baseRef,
        episodeId: "episode-session",
        episodeSessionFile: join(f.root, "episode.jsonl"),
        episodeActiveSessionId: "active-route",
      };
      f.ownership.write(f.root, active);
      return { ...active, reused: false };
    },
  }, { engine: "local" });

  assert.deepEqual(observed, {
    taskId: "PRIMECLAW-1",
    status: "In Progress",
    reservationStatus: "provisioning",
    baseRef: observed.head,
    head: observed.head,
    paths: [f.task.path],
  });
  assert.equal(result.status, "active");
  assert.equal(result.integrationBranch, "main");
  assert.match(result.admissionPushError, /push/i);
  assert.equal(result.branchLocalStatus.localTaskEvidence.commit, result.baseRef);
  assert.ok(!Object.hasOwn(result.branchLocalStatus, "publishedTaskEvidence"));
  assert.deepEqual(commitPaths(f.root), [f.task.path]);
  assert.equal(git(f.root, "status", "--short"), "M unrelated.txt");
  assert.deepEqual(f.events.filter(([name]) => name === "ownership-write"), [
    ["ownership-write", "provisioning"], ["ownership-write", "active"],
  ]);
});

test("grandfathered Backlog admission accepts published default master and retains its exact task-only base commit", async (t) => {
  const f = fixture();
  const remote = realpathSync(mkdtempSync(join(tmpdir(), "prime-claw-master-remote-")));
  t.after(() => { rmSync(f.root, { recursive: true, force: true }); rmSync(remote, { recursive: true, force: true }); });
  git(remote, "init", "-q", "--bare");
  git(remote, "symbolic-ref", "HEAD", "refs/heads/master");
  git(f.root, "branch", "-m", "master");
  git(f.root, "remote", "add", "origin", remote);
  git(f.root, "push", "-qu", "origin", "master");
  const plannedHead = git(f.root, "rev-parse", "HEAD");
  const originalTask = view(f.root);
  let allocations = 0;
  const result = await createTaskEpisode("PRIMECLAW-1", "master-call", f.ctx, {
    ...f.dependencies,
    allocateTaskEpisode: async () => {
      allocations += 1;
      assert.equal(f.record.integrationBranch, "master");
      assert.equal(view(f.root).status, "In Progress");
      assert.deepEqual(commitPaths(f.root, f.record.baseRef), [f.task.path]);
      const active = {
        ...f.record, status: "active", worktree: join(f.root, "episode-worktree"),
        branch: "episode/master-task", head: f.record.baseRef,
        episodeId: "master-episode", episodeSessionFile: join(f.root, "episode.jsonl"),
        episodeActiveSessionId: "master-route",
      };
      f.ownership.write(f.root, active);
      return { ...active, reused: false };
    },
  }, { engine: "local" });

  assert.equal(allocations, 1);
  assert.equal(result.integrationBranch, "master");
  assert.equal(result.baseRef, git(f.root, "rev-parse", "HEAD"));
  assert.equal(result.head, result.baseRef);
  assert.notEqual(result.baseRef, plannedHead, "grandfathered status commit remains the exact Episode base");
  assert.equal(git(f.root, "rev-parse", `${result.baseRef}^`), plannedHead);
  assert.equal(git(f.root, "branch", "--show-current"), "master");
  assert.equal(git(f.root, "rev-parse", "@{upstream}"), result.baseRef);
  assert.equal(git(remote, "rev-parse", "HEAD"), result.baseRef);
  assert.equal(view(f.root).implementationPlan, originalTask.implementationPlan);
  assert.equal(git(f.root, "status", "--short"), "M unrelated.txt");
  assert.equal(result.admissionPushError, undefined);
  assert.deepEqual(result.branchLocalStatus.publishedTaskEvidence, result.branchLocalStatus.localTaskEvidence);
  assert.equal(result.branchLocalStatus.publishedTaskEvidence.commit, result.baseRef);
});

test("pre-reservation failure reports the one native admission without choosing a rollback", async () => {
  const f = fixture();
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "tool-call", f.ctx, {
    ...f.dependencies,
    reserveTaskOwnership() { throw new Error("reservation rejected before write"); },
    allocateTaskEpisode: async () => { assert.fail("must not allocate"); },
  }, { engine: "local" }), /reservation rejected before write.*Native admission result:.*Current ownership: null/);
  assert.equal(view(f.root).status, "In Progress");
  assert.equal(f.record, null);
  assert.deepEqual(commitPaths(f.root), [f.task.path]);
  assert.equal(git(f.root, "log", "-1", "--pretty=%s"), "chore: admit PRIMECLAW-1 episode");
  assert.equal(git(f.root, "status", "--short"), "M unrelated.txt");
});


test("post-reservation allocation failure retains exact uncertain resources without a second task mutation", async () => {
  const f = fixture();
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "tool-call", f.ctx, {
    ...f.dependencies,
    allocateTaskEpisode: async () => {
      f.ownership.write(f.root, { ...f.record, status: "uncertain", uncertaintyReason: "session publication outcome unknown" });
      throw new Error("session publication outcome unknown");
    },
  }, { engine: "local" }), /session publication outcome unknown.*Native admission result:.*Current ownership:.*operation-1234/);
  const task = view(f.root);
  assert.equal(task.status, "In Progress");
  assert.equal(task.implementationNotes, null);
  assert.equal(f.record.status, "uncertain");
  assert.equal(f.record.operationId, "operation-1234");
  assert.deepEqual(commitPaths(f.root), [f.task.path]);
  assert.equal(git(f.root, "status", "--short"), "M unrelated.txt");
  const head = git(f.root, "rev-parse", "HEAD");
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "again", f.ctx, f.dependencies, { engine: "local" }), /Non-terminal Episode ownership already exists/);
  assert.equal(git(f.root, "rev-parse", "HEAD"), head);
});


test("task admission uses the selected code branch without a literal-main suitability gate", async () => {
  const f = fixture();
  git(f.root, "checkout", "-qb", "selected-code-base");
  let reached = false;
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "non-main", f.ctx, {
    ...f.dependencies,
    reserveTaskOwnership(input) {
      reached = true;
      assert.equal(input.baseRef, git(f.root, "rev-parse", "HEAD"));
      throw new Error("selected-base reservation observation");
    },
  }, { engine: "local" }), /selected-base reservation observation/);
  assert.equal(reached, true);
  assert.equal(git(f.root, "branch", "--show-current"), "selected-code-base");
  assert.equal(view(f.root).status, "In Progress");
  assert.deepEqual(commitPaths(f.root), [f.task.path]);
});


test("authorized selected-ticket edits reach native exact-file commit while nonterminal ownership still prevents duplication", async () => {
  const dirty = fixture();
  execFileSync(BACKLOG, ["task", "edit", "PRIMECLAW-1", "--append-notes", "authorized coherent selected edit"], { cwd: dirty.root });
  git(dirty.root, "add", "--", dirty.task.path);
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "dirty-selected", dirty.ctx, {
    ...dirty.dependencies, reserveTaskOwnership() { throw new Error("selected edit committed"); },
  }, { engine: "local" }), /selected edit committed/);
  assert.equal(view(dirty.root).status, "In Progress");
  assert.match(view(dirty.root).implementationNotes, /authorized coherent selected edit/);
  assert.deepEqual(commitPaths(dirty.root), [dirty.task.path]);

  const owned = fixture();
  owned.ownership.write(owned.root, {
    version: 1, status: "provisioning", operationId: "other", engine: "local", ownerSessionId: "owner-session",
    sourceLocation: ".ralph/plans/future/other", slug: "other", baseRef: "base", bundleDigest: "0".repeat(64), createdAt: "x", updatedAt: "x",
  });
  const head = git(owned.root, "rev-parse", "HEAD");
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "owned", owned.ctx, owned.dependencies, { engine: "local" }), /Non-terminal Episode ownership already exists/);
  assert.equal(git(owned.root, "rev-parse", "HEAD"), head);
  assert.equal(view(owned.root).status, "In Planning");
});


test("task admission ignores another Conversation's independent ownership", async () => {
  const f = fixture();
  const foreign = {
    version: 1, status: "provisioning", operationId: "foreign", engine: "local", ownerSessionId: "foreign-owner",
    sourceLocation: ".ralph/plans/future/foreign", slug: "foreign", baseRef: "base", bundleDigest: "0".repeat(64),
    createdAt: "x", updatedAt: "x",
  };
  f.ownership.write(f.root, foreign);

  const result = await createTaskEpisode("PRIMECLAW-1", "tool-call", f.ctx, {
    ...f.dependencies,
    allocateTaskEpisode: async () => {
      const active = {
        ...f.record,
        status: "active",
        worktreeName: "prime-claw-primeclaw-1-episode-operation",
        worktree: join(f.root, "episode-worktree"),
        branch: "episode/primeclaw-1-operation",
        head: f.record.baseRef,
        episodeId: "episode-session",
        episodeSessionFile: join(f.root, "episode.jsonl"),
        episodeActiveSessionId: "active-route",
      };
      f.ownership.write(f.root, active);
      return { ...active, reused: false };
    },
  }, { engine: "local" });

  assert.equal(result.ownerSessionId, "owner-session");
  assert.deepEqual(f.ownership.read(f.root, "foreign-owner"), foreign);
});


test("different Conversations create different task Episodes without repository cardinality", async () => {
  const f = fixture();
  const created = execFileSync(BACKLOG, [
    "task", "create", "Second task-native admission fixture",
    "--status", "In Planning",
    "--description", "Create another exact Episode",
    "--plan", "1. Create the second bounded resource.\n2. Verify exact identity.",
    "--plain",
  ], { cwd: f.root, encoding: "utf8" });
  const secondId = created.match(/PRIMECLAW-[0-9.]+/)?.[0];
  assert.ok(secondId);
  const secondTask = view(f.root, secondId);
  git(f.root, "add", "--", secondTask.path);
  git(f.root, "commit", "-q", "--only", "-m", "plan second exact task", "--", secondTask.path);

  const productionDependencies = {
    admissionGit: f.dependencies.admissionGit,
    admissionRunner: f.dependencies.admissionRunner,
    taskResolver: f.dependencies.taskResolver,
    now: f.dependencies.now,
    allocateTaskEpisode: async (_taskId, ctx) => {
      const ownerSessionId = ctx.sessionManager.getSessionId();
      const reserved = readEpisodeOwnership(f.root, ownerSessionId);
      assert.equal(reserved.status, "provisioning");
      const active = {
        ...reserved,
        status: "active",
        worktreeName: `worktree-${ownerSessionId}`,
        worktree: join(f.root, `worktree-${ownerSessionId}`),
        branch: `episode/${ownerSessionId}`,
        head: reserved.baseRef,
        episodeId: `episode-${ownerSessionId}`,
        episodeSessionFile: join(f.root, `${ownerSessionId}.jsonl`),
        episodeActiveSessionId: `route-${ownerSessionId}`,
      };
      writeEpisodeOwnership(f.root, active);
      return { ...active, reused: false };
    },
  };
  const secondCtx = {
    ...f.ctx,
    sessionManager: {
      ...f.ctx.sessionManager,
      getSessionId: () => "second-owner",
      getSessionFile: () => join(f.root, "second-owner.jsonl"),
    },
  };

  const [first, second] = await Promise.all([
    createTaskEpisode("PRIMECLAW-1", "tool-call-one", f.ctx, {
      ...productionDependencies, reservationOperationId: "operation-first",
    }, { engine: "local" }),
    createTaskEpisode(secondId, "tool-call-two", secondCtx, {
      ...productionDependencies, reservationOperationId: "operation-second",
    }, { engine: "local" }),
  ]);

  assert.deepEqual(new Set([first.ownerSessionId, second.ownerSessionId]), new Set(["owner-session", "second-owner"]));
  assert.deepEqual(readAllEpisodeOwnership(f.root).map((record) => record.ownerSessionId), ["owner-session", "second-owner"]);
  assert.equal(view(f.root, "PRIMECLAW-1").status, "In Progress");
  assert.equal(view(f.root, secondId).status, "In Progress");
});


test("separate processes serialize task status commit and reservation before slow push", async () => {
  const f = fixture();
  const created = execFileSync(BACKLOG, [
    "task", "create", "Second process admission fixture",
    "--status", "In Planning",
    "--description", "Create an independently owned Episode",
    "--plan", "1. Create the bounded resource.\n2. Verify exact identity.",
    "--plain",
  ], { cwd: f.root, encoding: "utf8" });
  const secondId = created.match(/PRIMECLAW-[0-9.]+/)?.[0];
  assert.ok(secondId);
  const secondTask = view(f.root, secondId);
  git(f.root, "add", "--", secondTask.path);
  git(f.root, "commit", "-q", "--only", "-m", "plan second process task", "--", secondTask.path);

  const worker = join(f.root, "admission-worker.mjs");
  const specUrl = new URL("../src/prime-agent-plugin/extension-support/spec-episode.ts", import.meta.url).href;
  const ownershipUrl = new URL("../src/prime-agent-plugin/extension-support/episode-ownership.ts", import.meta.url).href;
  const resolverUrl = new URL("../src/prime-agent-plugin/extension-support/reviewed-plan-support.ts", import.meta.url).href;
  writeFileSync(worker, `
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { CliTaskEpisodeAdmissionGit, createTaskEpisode } from ${JSON.stringify(specUrl)};
import { readEpisodeOwnership, writeEpisodeOwnership } from ${JSON.stringify(ownershipUrl)};
import { resolveBacklogTask } from ${JSON.stringify(resolverUrl)};
const [root, taskId, ownerSessionId, barrier, backlog] = process.argv.slice(2);
class Runner {
  run(command, args, options = {}) {
    const result = spawnSync(command === "backlog" ? backlog : command, args, { cwd: options.cwd, encoding: "utf8" });
    if (result.status !== 0 && !options.allowFailure) throw new Error(result.stderr || result.stdout);
    return { stdout: result.stdout || "", stderr: result.stderr || "", status: result.status ?? 1 };
  }
}
class AdmissionGit extends CliTaskEpisodeAdmissionGit {
  push() {
    if (ownerSessionId === "owner-first") {
      process.stdout.write("READY_IN_PUSH\\n");
      readFileSync(barrier);
    }
  }
}
const ctx = { cwd: root, model: { provider: "test", id: "model" }, sessionManager: {
  getSessionId: () => ownerSessionId, getSessionFile: () => join(root, ownerSessionId + ".jsonl"), getHeader: () => ({ rlmDepth: 0 }),
} };
const dependencies = {
  admissionGit: new AdmissionGit(), admissionRunner: new Runner(), taskResolver: resolveBacklogTask,
  allocateTaskEpisode: async () => {
    const reserved = readEpisodeOwnership(root, ownerSessionId);
    const active = { ...reserved, status: "active", worktree: join(root, ownerSessionId + "-worktree"), branch: "episode/" + ownerSessionId,
      head: reserved.baseRef, episodeId: "episode-" + ownerSessionId, episodeSessionFile: join(root, "episode-" + ownerSessionId + ".jsonl"), episodeActiveSessionId: "route-" + ownerSessionId };
    writeEpisodeOwnership(root, active);
    return { ...active, reused: false };
  },
};
try {
  const result = await createTaskEpisode(taskId, "call-" + ownerSessionId, ctx, dependencies, { engine: "local" });
  process.stdout.write(JSON.stringify({ outcome: "created", taskId: result.taskId, baseRef: result.baseRef }) + "\\n");
} catch (error) {
  process.stdout.write(JSON.stringify({ outcome: "failed", error: String(error) }) + "\\n");
}
`);
  const barrier = join(f.root, "release.fifo");
  execFileSync("mkfifo", [barrier]);
  const run = (taskId, ownerSessionId) => {
    const child = spawn(process.execPath, ["--experimental-strip-types", worker, f.root, taskId, ownerSessionId, barrier, BACKLOG], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "", stderr = "", readyResolve;
    const ready = new Promise((resolveReady) => { readyResolve = resolveReady; });
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; if (stdout.includes("READY_IN_PUSH")) readyResolve(); });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const done = new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr)));
    });
    return { child, done, ready };
  };

  const first = run("PRIMECLAW-1", "owner-first");
  await first.ready;
  const second = run(secondId, "owner-second");
  const secondResult = await second.done;
  writeFileSync(barrier, "release");
  const firstResult = await first.done;

  assert.match(firstResult.stdout, /"outcome":"created"/);
  assert.match(secondResult.stdout, /"outcome":"created"/);
  assert.equal(view(f.root, "PRIMECLAW-1").status, "In Progress");
  assert.equal(view(f.root, secondId).status, "In Progress");
  assert.deepEqual(readAllEpisodeOwnership(f.root).map((record) => record.ownerSessionId), ["owner-first", "owner-second"]);
});


test("registered Backlog create reports actual default status and reservation failure without selecting another lifecycle action", async () => {
  const f = fixture(), tools = new Map();
  // Role judgment belongs to the edited workflow, not RLM metadata.
  f.ctx.sessionManager.getHeader = () => ({ rlmDepth: 3 });
  const beforeIndex = git(f.root, "diff", "--cached", "--binary");
  let allocations = 0;
  createReviewedPlanExtension({
    ...f.dependencies,
    providerTaskResolver: (cwd, id) => ({ ...f.dependencies.taskResolver(cwd, id), provider: "backlog" }),
    async placementResolver() { return { engine: "local" }; },
    allocateTaskEpisode: async () => { allocations += 1; throw new Error("registered allocation failure"); },
  })({ registerTool(tool) { tools.set(tool.name, tool); }, registerCommand() {}, on() {}, sendUserMessage() { assert.fail("no extra assignment"); } });
  const result = await tools.get("create_task_episode").execute("registered-default", { taskId: "PRIMECLAW-1" }, undefined, undefined, f.ctx);
  assert.equal(result.isError, true);
  assert.match(result.details.error, /registered allocation failure.*Native admission result:.*Current ownership:.*operation-1234/);
  assert.equal(allocations, 1);
  assert.equal(view(f.root).status, "In Progress");
  assert.equal(f.record.status, "provisioning");
  assert.equal(git(f.root, "log", "-1", "--pretty=%s"), "chore: admit PRIMECLAW-1 episode");
  assert.equal(git(f.root, "diff", "--cached", "--binary"), beforeIndex);
});


test("retained promotion tolerates an unrelated task admission while selecting its captured base", async () => {
  const f = fixture();
  const location = ".ralph/plans/future/alpha";
  mkdirSync(join(f.root, location), { recursive: true });
  writeFileSync(join(f.root, location, "SPECIFICATION.md"), "Bounded retained specification.\n");
  writeFileSync(join(f.root, location, "IMPLEMENTATION_PLAN.md"), "1. Promote exact source.\n2. Verify it.\n");
  assert.equal(reconcileLegacySpecificationInventory(f.root, "initialize").status, "created");
  // This retained-publication fixture deliberately tracks the allowlist. Model
  // the documented operator opt-in without changing the creation-only default.
  const exclude = resolve(f.root, git(f.root, "rev-parse", "--git-path", "info/exclude").trim());
  const exclusions = readFileSync(exclude, "utf8");
  assert.match(exclusions, /^\/\.prime-claw\/$/m);
  assert.equal(git(f.root, "check-ignore", "--", ".prime-claw/legacy-specifications.json").trim(), ".prime-claw/legacy-specifications.json");
  writeFileSync(exclude, exclusions.replace(/^\/\.prime-claw\/\r?\n/gm, ""));
  mkdirSync(join(f.root, ".agents", "skills", "execute"), { recursive: true });
  writeFileSync(join(f.root, ".agents", "skills", "execute", "SKILL.md"), "Retained execute fixture.\n");
  git(f.root, "add", "--", location, ".prime-claw/legacy-specifications.json", ".agents/skills/execute/SKILL.md");
  git(f.root, "commit", "-q", "-m", "add retained source");
  const capturedBase = git(f.root, "rev-parse", "HEAD");
  const digest = bundleContentDigest(join(f.root, location));
  let enteredResolve, releaseResolve;
  const entered = new Promise((resolveEntered) => { enteredResolve = resolveEntered; });
  const release = new Promise((resolveRelease) => { releaseResolve = resolveRelease; });
  const legacyCtx = {
    ...f.ctx,
    sessionManager: {
      ...f.ctx.sessionManager,
      getSessionId: () => "owner-legacy",
      getSessionFile: () => join(f.root, "owner-legacy.jsonl"),
    },
  };
  const publisher = {
    async createFresh(options) {
      const identity = { sessionId: "legacy-episode", sessionFile: join(f.root, "legacy-episode.jsonl") };
      writeFileSync(identity.sessionFile, "{}\n");
      await options.onAllocated?.(identity);
      return { ...identity, activeSessionId: "legacy-route" };
    },
    async deliverExecute() {},
    close() {},
  };
  const legacyPromise = createSpecEpisode(location, "legacy-call", legacyCtx, {
    orca: {
      async listReadySetups() {
        enteredResolve();
        await release;
        throw new OrcaUnavailableError("deliberate local fallback");
      },
    },
    publisher,
  }, { approvedBundleDigest: digest });
  await entered;

  const productionDependencies = {
    admissionGit: f.dependencies.admissionGit,
    admissionRunner: f.dependencies.admissionRunner,
    taskResolver: f.dependencies.taskResolver,
    now: f.dependencies.now,
    reservationOperationId: "mixed-mode-task-operation",
    allocateTaskEpisode: async () => {
      const reserved = readEpisodeOwnership(f.root, "owner-session");
      const active = {
        ...reserved, status: "active", worktree: join(f.root, "task-worktree"), branch: "episode/task",
        head: reserved.baseRef, episodeId: "task-episode", episodeSessionFile: join(f.root, "task-episode.jsonl"), episodeActiveSessionId: "task-route",
      };
      writeEpisodeOwnership(f.root, active);
      return { ...active, reused: false };
    },
  };
  const task = await createTaskEpisode("PRIMECLAW-1", "task-call", f.ctx, productionDependencies, { engine: "local" });
  releaseResolve();
  const legacy = await legacyPromise;

  assert.equal(task.status, "active");
  assert.equal(legacy.status, "active");
  assert.equal(legacy.baseRef, capturedBase);
  assert.notEqual(git(f.root, "rev-parse", "HEAD"), capturedBase);
  assert.equal(bundleContentDigest(join(f.root, location)), digest);
  assert.deepEqual(readAllEpisodeOwnership(f.root).map((record) => record.ownerSessionId), ["owner-legacy", "owner-session"]);
});


test("task status and plan eligibility belong to Markdown rather than the requested native creation operation", async () => {
  // These direct primitive calls prove policy removal, not semantic readiness.
  for (const args of [["--status", "In Design"], ["--plan", "TODO: write the implementation plan"]]) {
    const f = fixture();
    execFileSync(BACKLOG, ["task", "edit", ...args, "--plain", "--", "PRIMECLAW-1"], { cwd: f.root });
    await assert.rejects(createTaskEpisode("PRIMECLAW-1", "facts-only", f.ctx, {
      ...f.dependencies, reserveTaskOwnership() { throw new Error("native creation reached reservation"); },
    }, { engine: "local" }), /native creation reached reservation/);
    assert.equal(view(f.root).status, "In Progress");
    assert.equal(f.record, null);
    assert.deepEqual(commitPaths(f.root), [f.task.path]);
  }
});


test("failed In Progress commit leaves its actual native task state without another commit or status choice", async () => {
  const f = fixture(), real = f.dependencies.admissionGit;
  const head = git(f.root, "rev-parse", "HEAD");
  let commits = 0;
  const admissionGit = Object.assign(Object.create(real), {
    commitOnlyPath() { commits += 1; throw new Error("status commit rejected before write"); },
  });
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "commit-failure", f.ctx, {
    ...f.dependencies, admissionGit, allocateTaskEpisode: async () => { assert.fail("must not allocate"); },
  }, { engine: "local" }), /status commit rejected before write/);
  assert.equal(commits, 1);
  assert.equal(view(f.root).status, "In Progress");
  assert.equal(git(f.root, "rev-parse", "HEAD"), head);
  assert.notEqual(git(f.root, "status", "--porcelain", "--", f.task.path), "");
  assert.equal(f.record, null);
});


test("allocator return without durable active identity reports the exact retained reservation without Blocked publication", async () => {
  const f = fixture();
  await assert.rejects(createTaskEpisode("PRIMECLAW-1", "bad-result", f.ctx, {
    ...f.dependencies, allocateTaskEpisode: async () => ({ ...f.record, status: "active", reused: false }),
  }, { engine: "local" }), /exact active reservation identity.*Current ownership:.*provisioning/);
  assert.equal(view(f.root).status, "In Progress");
  assert.equal(f.record.status, "provisioning");
  assert.equal(view(f.root).implementationNotes, null);
});


test("task placement binds one exact ready local Orca setup without mutation", async () => {
  const setup = {
    id: "123e4567-e89b-12d3-a456-426614174000",
    projectId: "project",
    hostId: "local",
    path: "/project",
    displayName: "Local setup",
    environmentLabel: "Local",
  };
  let inventories = 0;
  const orca = { async listReadyTaskPlacementSetups(projectRoot) {
    inventories += 1;
    assert.equal(projectRoot, "/project");
    return [setup];
  } };
  const ctx = { hasUI: false, ui: {} };
  assert.deepEqual(
    await resolveTaskEpisodePlacement("/project", undefined, ctx, { orca }),
    { engine: "orca", projectSetupId: setup.id },
  );
  assert.deepEqual(
    await resolveTaskEpisodePlacement("/project", `id:${setup.id}`, ctx, { orca }),
    { engine: "orca", projectSetupId: setup.id },
  );
  assert.equal(inventories, 2);
});

test("task placement fails closed on zero, ambiguous, cancelled, or remote Orca setup", async () => {
  const local = (id) => ({
    id, projectId: "project", hostId: "local", path: `/project/${id}`,
    displayName: id, environmentLabel: "Local",
  });
  const noUi = { hasUI: false, ui: {} };
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", undefined, noUi, { orca: { async listReadyTaskPlacementSetups() { return []; } } }),
    /No ready Orca project-host setup/,
  );
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", undefined, noUi, { orca: { async listReadyTaskPlacementSetups() { return [local("a"), local("b")]; } } }),
    /require --host.*noninteractive/,
  );
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", undefined, { hasUI: true, ui: { async select() { return undefined; } } }, { orca: { async listReadyTaskPlacementSetups() { return [local("a"), local("b")]; } } }),
    /selection was cancelled; nothing was created/,
  );
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", undefined, noUi, { orca: { async listReadyTaskPlacementSetups() { return [{ ...local("a"), hostId: "remote" }]; } } }),
    /Remote Episode placement is disabled/,
  );
});

test("task placement uses local fallback only for proven Orca unavailability", async () => {
  const unavailable = { async listReadyTaskPlacementSetups() { throw new OrcaUnavailableError("orca missing"); } };
  const ctx = { hasUI: false, ui: {} };
  assert.deepEqual(
    await resolveTaskEpisodePlacement("/project", undefined, ctx, { orca: unavailable }),
    { engine: "local" },
  );
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", "id:123e4567-e89b-12d3-a456-426614174000", ctx, { orca: unavailable }),
    /Explicit Episode host.*inventory is unavailable/,
  );
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", undefined, ctx, { orca: { async listReadyTaskPlacementSetups() { throw new Error("bad inventory"); } } }),
    /bad inventory/,
  );
});


test("production task placement falls back only when the Orca command is absent", async () => {
  const ctx = { hasUI: false, ui: {} };
  const missing = new CliOrcaAdapter(() => {
    const error = new Error("spawn orca ENOENT");
    error.code = "ENOENT";
    throw error;
  });
  assert.deepEqual(
    await resolveTaskEpisodePlacement("/project", undefined, ctx, { orca: missing }),
    { engine: "local" },
  );

  const malformed = new CliOrcaAdapter(() => "not-json");
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", undefined, ctx, { orca: malformed }),
    /returned malformed JSON/,
  );
  const rejected = new CliOrcaAdapter(() => JSON.stringify({ ok: false, error: "inventory denied" }));
  await assert.rejects(
    resolveTaskEpisodePlacement("/project", undefined, ctx, { orca: rejected }),
    /inventory denied/,
  );
});

test("ordinary task status commit targets one literal path and preserves unrelated staged files", () => {
  const f = fixture();
  const selected = "backlog/tasks/selected[1].md", other = "backlog/tasks/selected1.md";
  writeFileSync(join(f.root, selected), "selected baseline\n");
  writeFileSync(join(f.root, other), "foreign baseline\n");
  git(f.root, "--literal-pathspecs", "add", "--", selected, other);
  git(f.root, "commit", "-qm", "literal path fixtures");
  writeFileSync(join(f.root, selected), "authorized selected edit\n");
  writeFileSync(join(f.root, other), "foreign staged edit\n");
  git(f.root, "--literal-pathspecs", "add", "--", other);
  const staged = git(f.root, "diff", "--cached", "--binary");
  const head = new CliTaskEpisodeAdmissionGit().commitOnlyPath(f.root, selected, "literal selected ticket");
  assert.deepEqual(commitPaths(f.root, head), [selected]);
  assert.equal(git(f.root, "diff", "--cached", "--binary"), staged);
  assert.equal(readFileSync(join(f.root, other), "utf8"), "foreign staged edit\n");
});
