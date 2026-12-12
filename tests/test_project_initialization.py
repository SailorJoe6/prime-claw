"""Project initialization and reconciliation acceptance coverage."""
import hashlib
import json
import subprocess
import time
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT/"src/prime-agent-plugin"

def test_delivery_manifest_covers_every_shipped_source_once():
    inventory=json.loads((SOURCE/"asset-inventory.json").read_text())
    rows=inventory["assets"]
    assert inventory["schemaVersion"]==2
    assert set(inventory)=={"schemaVersion","predecessorRetiredPluginFiles","assets"}
    assert len({row["id"] for row in rows})==len(rows)
    assert len({row["source"] for row in rows})==len(rows)
    inventoried={row["source"] for row in rows}
    shipped={str(path.relative_to(SOURCE)) for path in SOURCE.rglob("*") if path.is_file()}
    assert inventoried==shipped
    targets=[(target["class"],target.get("destination")) for row in rows for target in row["targets"]]
    assert len(targets)==len(set(targets))
    assert all((SOURCE/row["source"]).is_file() and not (SOURCE/row["source"]).is_symlink() for row in rows)

def test_prepare_is_repository_generic_progressive_discovery():
    prepare=" ".join((SOURCE/"skills/project-templates/prepare.md").read_text().split())
    assert "`/skill:goals-and-heartbeats`" in prepare
    assert "unless that exact skill is already present in the current context" in prepare
    assert "use the shared tracking guidance before deciding whether work needs a ticket" in prepare
    for sentinel in (
        "Agent instructions and local policy",
        "Project overview",
        "Contribution and development guidance",
        "Documentation map",
        "Native work commands",
        "bounded root listing",
        "Never recursively load all docs",
    ):
        assert sentinel in prepare
    assert "Missing files, directories, commands, and tools are valid" in prepare
    assert "If a README, overview, manifest, or equivalent entry point exists" in prepare
    assert "a project may provide none" in prepare
    assert "Backlog.md" not in prepare
    assert "backlog task list" not in prepare
    assert "prime-claw" not in prepare.lower()
    assert "VISION.md" not in prepare
    assert "LONG_RANGE_PLAN.md" not in prepare
    assert "docs/" not in prepare


def test_builder_project_uses_regular_project_assets_and_no_legacy_skill_tree():
    project_rows=[]
    for row in json.loads((SOURCE/"asset-inventory.json").read_text())["assets"]:
        for target in row["targets"]:
            if target["class"]=="project-customizable": project_rows.append({**row, **target})
    manifest=json.loads((ROOT/".prime-claw/templates.json").read_text())
    assert set(manifest["assets"])=={row["id"] for row in project_rows}
    for row in project_rows:
        destination=ROOT/row["destination"]
        source=SOURCE/row["source"]
        assert destination.is_file() and not destination.is_symlink()
        installed=manifest["assets"][row["id"]]
        if row["id"]=="project-skill-prepare":
            customized=destination.read_text()
            assert destination.read_bytes()!=source.read_bytes()
            assert "Prepare — prime-claw session orientation" in customized
            assert "docs/user-stories/README.md" in customized
            assert "docs/information-architecture.md" in customized
            assert 'backlog task list --status "In Design" --status "In Planning" --ready --plain' in customized
            assert 'backlog task list --status "To Do"' not in customized
            assert installed["state"]=="customized"
        elif row["id"] in {"project-skill-design", "project-skill-spec-it-out"}:
            customized=destination.read_text()
            assert destination.read_bytes()!=source.read_bytes()
            assert "This repository now defaults to `In Design`" in customized
            assert "temporary default" not in customized
            assert installed["state"]=="customized"
            assert installed["installedSha256"]==hashlib.sha256(destination.read_bytes()).hexdigest()
            assert installed["availableUpstreamSha256"]==hashlib.sha256(source.read_bytes()).hexdigest()
            assert installed["baselineSha256"]!=installed["availableUpstreamSha256"]
        elif row["id"] in {"project-workflow-implement-prep", "project-workflow-implement-spec"}:
            # Existing builder evidence: these two entries retain their older
            # baseline and customized state even though current bytes equal
            # available upstream. Do not reset the real files or manifest just
            # to make the fixture look managed.
            retained={
                "project-workflow-implement-prep": (
                    "bdb1f929f34711a27305b203e35340c54a955150ab7258820f3e0069bd486088",
                    "d98d71db19eeb99420c011e6afc9a2ee01d7b760bca79a8f3412139930f02009",
                ),
                "project-workflow-implement-spec": (
                    "1b9fa01f1e0493fc6078683ae5872dfd32bb2419906247645c363168edb8eb3f",
                    "4bf58556ef76c8315a99ad6f863d9a796a1c5af8b1417e575ad57a65a04da576",
                ),
            }
            baseline,actual=retained[row["id"]]
            assert installed=={
                "source":row["source"], "destination":row["destination"],
                "baselineSha256":baseline, "installedSha256":actual,
                "acceptedOverrideSha256":None, "availableUpstreamSha256":actual,
                "state":"customized",
                "provenance":{
                    "scope":"project", "exposure":"internal",
                    "customization":"project-customizable", "lifecycleTrigger":"implement-spec",
                },
            }
            assert hashlib.sha256(destination.read_bytes()).hexdigest()==actual
            assert hashlib.sha256(source.read_bytes()).hexdigest()==actual
        elif row["id"] in {"project-workflow-implement-prep", "project-workflow-implement-spec"}:
            # Retained workflow provenance can predate a manual/current-byte
            # restoration. Do not mutate the real builder assets to settle it.
            assert installed["state"] in {"managed", "customized"}
            assert installed["acceptedOverrideSha256"] is None
            assert hashlib.sha256(destination.read_bytes()).hexdigest()==installed["installedSha256"]
            assert installed["installedSha256"]==installed["availableUpstreamSha256"]
            assert installed["availableUpstreamSha256"]==hashlib.sha256(source.read_bytes()).hexdigest()
            assert installed["provenance"]["exposure"]=="internal"
            if installed["state"]=="managed":
                assert installed["baselineSha256"]==installed["availableUpstreamSha256"]
            else:
                assert installed["baselineSha256"]!=installed["availableUpstreamSha256"]
        elif row["id"] in {"project-workflow-plan-task-prep", "project-workflow-implement-task-prep", "project-workflow-plan-task"}:
            # These unchanged assets retain pre-existing current-hash qualifications
            # from the accepted Task55 snapshot. Do not reset content or rebaseline
            # historical decisions just to turn metadata into an all-hashes gate.
            assert installed["acceptedOverrideSha256"] is None
            assert installed["state"] == ("customized" if row["id"] == "project-workflow-plan-task" else "managed")
            if row["id"] != "project-workflow-plan-task":
                assert destination.read_bytes() == source.read_bytes()
            else:
                assert "concurrent" in destination.read_text().lower()
        else:
            assert installed["state"]=="managed"
            assert hashlib.sha256(destination.read_bytes()).hexdigest()==installed["installedSha256"]
    assert not (ROOT/".ralph/skills").exists()
    tracked_plans=subprocess.run(
        ["git","-C",ROOT,"ls-files","--",".ralph/plans"],
        check=True,capture_output=True,text=True,
    ).stdout.splitlines()
    # Historical archived evidence exists unchanged in both accepted merge parents;
    # it is not an active/future plan authority and must not be deleted for a test.
    assert tracked_plans==[
        ".ralph/plans/archive/replace-beads/EXECUTION_PLAN.md",
        ".ralph/plans/archive/replace-beads/SPECIFICATION.md",
    ]
    for name in ("design-legacy", "spec-it-out-legacy"):
        assert (ROOT/".agents/skills"/name/"SKILL.md").is_file()
    prepare_state=manifest["assets"]["project-skill-prepare"]
    assert prepare_state["state"]=="customized"
    assert prepare_state["source"]=="skills/project-templates/prepare.md"
    assert prepare_state["destination"]==".agents/skills/prepare/SKILL.md"
    assert prepare_state["provenance"]=={
        "scope":"project",
        "exposure":"discoverable",
        "customization":"project-customizable",
        "lifecycleTrigger":"project-reconcile",
    }

def test_project_initialization_docs_name_every_managed_workflow():
    docs=(ROOT/"docs/project-initialization.md").read_text()
    inventory=json.loads((SOURCE/"asset-inventory.json").read_text())
    destinations={
        Path(target["destination"]).name
        for row in inventory["assets"]
        for target in row["targets"]
        if target["class"]=="project-customizable"
        and target["destination"].startswith(".prime-claw/workflows/")
    }
    assert destinations
    for name in destinations:
        assert name in docs


def test_project_initialization_node_suite(tier1_container):
    result=tier1_container.run("node","--experimental-strip-types","--test","/workspace/tests/project_initialization_extension.test.mjs",timeout=180)
    (tier1_container.share.parent / "project-initialization-node.tap").write_text(
        result.stdout + result.stderr
    )
    assert result.returncode==0,result.stdout+result.stderr

def test_project_initialization_active_backlog_node_suite(tier1_container):
    result=tier1_container.run("node","--experimental-strip-types","--test","/workspace/tests/project_initialization_active_backlog.test.mjs",timeout=180)
    (tier1_container.share.parent / "project-initialization-active-backlog-node.tap").write_text(
        result.stdout + result.stderr
    )
    assert result.returncode==0,result.stdout+result.stderr


def test_template_review_node_suite(tier1_container):
    result=tier1_container.run("node","--experimental-strip-types","--test","/workspace/tests/template_review.test.mjs",timeout=180)
    assert result.returncode==0,result.stdout+result.stderr


def test_two_processes_cannot_both_take_over_the_same_stale_lock(tmp_path):
    project=tmp_path/"project";project.mkdir();state=project/".prime-claw";state.mkdir()
    lock=state/"reconcile.lock";lock.write_text(json.dumps({"pid":99999999,"token":"stale-token","createdAt":"2020-01-01T00:00:00Z"})+"\n")
    barrier=tmp_path/"go";events=tmp_path/"events"
    module=(SOURCE/"extension-support/project-initialization.ts").as_uri()
    code='import { existsSync, appendFileSync } from "node:fs";\nconst { acquireProjectMutationLock } = await import(process.argv[1]);\nconst [project,barrier,events,name]=process.argv.slice(2);\nwhile(!existsSync(barrier)) await new Promise(resolve=>setTimeout(resolve,5));\ntry { const release=acquireProjectMutationLock(project);appendFileSync(events,`acquired ${name} ${Date.now()}\\n`);await new Promise(resolve=>setTimeout(resolve,300));release();appendFileSync(events,`released ${name} ${Date.now()}\\n`); }\ncatch(error){appendFileSync(events,`failed ${name} ${String(error)}\\n`);process.exitCode=2;}\n'
    argv=["node","--experimental-strip-types","--input-type=module","-e",code,module,str(project),str(barrier),str(events)]
    first=subprocess.Popen([*argv,"a"],cwd=ROOT)
    second=subprocess.Popen([*argv,"b"],cwd=ROOT)
    time.sleep(0.05);barrier.write_text("go\n")
    codes=[first.wait(timeout=10),second.wait(timeout=10)]
    lines=events.read_text().splitlines()
    assert sorted(codes)==[0,2],lines
    assert sum(line.startswith("acquired") for line in lines)==1
    assert not lock.exists()
    assert not (state/"reconcile.lock.recovery").exists()


def test_first_native_session_does_not_initialize_or_discover_project_skills(tier1_container, ctmp):
    project=ctmp/"first-session-project";project.mkdir()
    subprocess.run(["git","init","-q","-b","main",str(project)],check=True)
    before={str(path.relative_to(project)):path.read_bytes() for path in project.rglob("*") if path.is_file()}
    request=json.dumps({"id":"commands","type":"get_commands"})+"\n"
    result=tier1_container.run(
        "/workspace/scripts/run-prime-agent-probe.sh",tier1_container.prime_agent,"--mode","rpc","--offline","--no-session",
        "--no-prompt-templates","--no-context-files","--no-extensions",
        "--cwd",str(project),"-e","/workspace/src/prime-agent-plugin/extensions/project-initialization.ts",
        input_text=request,env={"HOME":str(ctmp)},timeout=60,workdir=None,
    )
    assert result.returncode==0,result.stdout+result.stderr
    responses=[json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")]
    command_response=next(row for row in responses if row.get("id")=="commands")
    commands=command_response["data"]["commands"]
    by_name={row["name"]:row for row in commands}
    # get_commands is not a normal LLM turn. Startup must neither manufacture a
    # turn nor install project skills in order to make this request succeed.
    for name in ("skill:prepare","skill:execute","skill:design-legacy","skill:spec-it-out-legacy"):
        assert name not in by_name
    after={str(path.relative_to(project)):path.read_bytes() for path in project.rglob("*") if path.is_file()}
    assert after==before
    for relative in (".agents", ".prime-claw", ".backlog", "backlog", "backlog.config.yml"):
        assert not (project/relative).exists(),relative


def test_initialization_skill_is_one_global_managed_asset_before_project_setup():
    inventory=json.loads((SOURCE/"asset-inventory.json").read_text())
    assets={row["id"]:row for row in inventory["assets"]}
    source="skills/initialize-prime-claw/SKILL.md"
    assert assets["global-initialize-prime-claw"]=={
        "id":"global-initialize-prime-claw","source":source,
        "targets":[{"class":"plugin-root-managed","destination":source}],
    }
    text=" ".join((SOURCE/source).read_text().split())
    for required in (
        "name: initialize-prime-claw", "setup, upgrades", 'initialize_prime_claw(action="reconcile")',
        "action=review-request", "standard Git patch as text", "Git index stay unchanged",
        "action=accept-override", "action=reset", "explicit content decision",
        "action=review-restore", "action=review-keep", "Never discard the record automatically",
        "action=switch-request", "action=switch-confirm", "targetProvider=backlog",
        "quiesced", "source deletion", "Existing active version-2 Episodes",
        "An existing Backlog destination alongside Beads is expected input",
        "Read outgoing Beads as-is", "publication", "never grants provider migration",
    ):
        assert required in text
    assert not any("migration" in path.parent.name for path in (SOURCE/"skills").glob("*/SKILL.md"))
    extension=(SOURCE/"extensions/project-initialization.ts").read_text()
    assert "registerCommand" not in extension
    assert "parseCommand" not in extension
    assert "confirmedReady" not in extension and "visibleConfirmed" not in extension


def test_startup_guidance_is_delivered_markdown_with_llm_timing_and_existing_decision_boundaries():
    inventory=json.loads((SOURCE/"asset-inventory.json").read_text())
    source="skills/initialize-prime-claw/STARTUP.md"
    rows=[row for row in inventory["assets"] if row["source"]==source]
    assert len(rows)==1
    assert rows[0]["targets"]==[{"class":"plugin-root-managed","destination":source}]
    assert not any(target["class"]=="project-customizable" for target in rows[0]["targets"])
    text=" ".join((SOURCE/source).read_text().split())
    # Check the editable instruction, not a TypeScript request classifier or
    # a claimed model-compliance test. Node tests prove actual prompt delivery.
    for required in (
        "background guidance", "first normal turn", "not a new user command",
        "current request or assigned task", "defer initialization",
        "quick unrelated question", "not to modify the project",
        "ordinary LLM judgment", 'initialize_prime_claw(action="reconcile")',
        "mutation boundary", "no new mandatory human approval",
        "accepted local override", "resetting customized content", "deleting source data",
        "unpublished local-only task history", "active or uncertain Episode",
    ):
        assert required in text
    assert not (SOURCE/"skills/initialize-prime-claw/STARTUP.md/SKILL.md").exists()


def test_native_initialization_skill_discovery_before_any_project_setup(tier1_container, ctmp):
    project=ctmp/"uninitialized-project";project.mkdir()
    subprocess.run(["git","init","-q","-b","main",str(project)],check=True)
    installed=ctmp/"installed-plugin"
    applied=tier1_container.run(
        "/workspace/scripts/apply-prime-agent-plugin.sh",
        env={"PRIME_AGENT_PLUGIN_ROOT":str(installed)},workdir=None,timeout=60,
    )
    assert applied.returncode==0,applied.stdout+applied.stderr
    # The standard probe wrapper owns its config root. Place the delivered
    # global skills there, without enabling any project initializer extension.
    # The wrapper also shuts down this exact isolated Prime Agent generation.
    launcher=ctmp/"prime-agent-init-skill-probe"
    launcher.write_text(
        '#!/bin/sh\nset -eu\n'
        'if [ ! -e "$PRIME_AGENT_CODING_AGENT_DIR/skills" ]; then\n'
        f'  ln -s -- "{installed}/skills" "$PRIME_AGENT_CODING_AGENT_DIR/skills"\n'
        'fi\n'
        f'exec "{tier1_container.prime_agent}" "$@"\n'
    )
    launcher.chmod(0o755)
    request=json.dumps({"id":"commands","type":"get_commands"})+"\n"
    result=tier1_container.run(
        "/workspace/scripts/run-prime-agent-probe.sh",str(launcher),
        "--mode","rpc","--offline","--no-session","--no-extensions",
        "--no-prompt-templates","--no-context-files","--cwd",str(project),
        input_text=request,env={"HOME":str(ctmp)},workdir=None,timeout=60,
    )
    assert result.returncode==0,result.stdout+result.stderr
    responses=[json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")]
    commands=next(row for row in responses if row.get("id")=="commands")["data"]["commands"]
    by_name={row["name"]:row for row in commands}
    for name in ("initialize-prime-claw", "plan", "plan-spec", "implement-task", "implement-spec", "handoff"):
        assert f"skill:{name}" in by_name
        assert name not in by_name
        assert by_name[f"skill:{name}"]["sourceInfo"]["path"].endswith(f"/skills/{name}/SKILL.md")
    for relative in (".agents", ".prime-claw", ".backlog", "backlog", "backlog.config.yml"):
        assert not (project/relative).exists(),relative
