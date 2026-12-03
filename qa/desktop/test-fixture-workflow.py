"""Execute the actual YAML startup and teardown with a synthetic child."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

try:
    import yaml
except ModuleNotFoundError:
    if os.environ.get("GITHUB_ACTIONS") == "true" or os.environ.get("QA_REQUIRE_PLATFORM_TESTS") == "1":
        raise
    print("SKIP test-fixture-workflow.py: PyYAML is not installed (runs in the Linux preflight of manual-native-macos.yml)")
    raise SystemExit(0)

ROOT = Path(__file__).resolve().parents[2]
workflow = yaml.safe_load((ROOT / ".github/workflows/desktop-support.yml").read_text())
steps = workflow["jobs"]["support-export"]["steps"]
startup = next(step["run"] for step in steps if step.get("name", "").startswith("Start isolated bundled"))
teardown = next(step["run"] for step in steps if step.get("name", "").startswith("Tear down isolated bundled"))
guard = next(line for line in (ROOT / "qa/desktop/bundled-server-oidc-fixture.sh").read_text().splitlines()
             if "Refuse to reuse a fixture root." in line)

with tempfile.TemporaryDirectory(prefix="qa-native-workflow-") as name:
    root = Path(name)
    child = root / "qa/desktop/bundled-server-oidc-fixture.sh"
    child.parent.mkdir(parents=True)
    child.write_text("""set -euo pipefail
sleep 0.2
root="$QA_RUNTIME/bundled-server-oidc"
""" + guard + """
trap 'touch "$root/terminated"; exit 0' TERM
printf '%s:%s\\n' "$QA_DESKTOP_OBJECT_STORE" "$QA_DESKTOP_ALLOW_RUSTFS_FALLBACK" > "$root/owned"
printf '{}\\n' > "$QA_RUNTIME/evidence/bundled-server-runtime-auth.json"
sleep 0.2
printf '{}\\n' > "$QA_RUNTIME/evidence/bundled-server-fixture.json"
while :; do sleep 0.1; done
""")
    for scenario in ("fresh", "prep_failed", "existing"):
        runtime = root / scenario
        (runtime / "evidence").mkdir(parents=True)
        env = dict(os.environ, QA_RUNTIME=str(runtime), QA_DESKTOP_OBJECT_STORE="seaweedfs",
                   QA_DESKTOP_ALLOW_RUSTFS_FALLBACK="true",
                   QA_SEAWEED_PREP_OUTCOME="failure" if scenario == "prep_failed" else "success")
        if scenario in {"fresh", "prep_failed"}:
            body = (startup + '\npid=$(cat "$QA_RUNTIME/bundled-server-oidc.pid")\nkill -0 "$pid"\n' +
                    teardown + '\n! kill -0 "$pid" 2>/dev/null\n')
            result = subprocess.run(["bash", "-c", body], cwd=root, env=env, capture_output=True, timeout=35)
            assert result.returncode == 0, result.stderr
            expected_store = "rustfs" if scenario == "prep_failed" else "seaweedfs"
            assert (runtime / "bundled-server-oidc/owned").read_text().strip() == f"{expected_store}:true"
            assert (runtime / "bundled-server-oidc/terminated").is_file()
            assert not (runtime / "bundled-server-oidc.pid").exists()
        else:
            fixture = runtime / "bundled-server-oidc"
            fixture.mkdir()
            (fixture / "keep").touch()
            result = subprocess.run(["bash", "-c", startup], cwd=root, env=env, capture_output=True, timeout=10)
            assert result.returncode == 1 and b"Refuse to reuse a fixture root." in result.stderr, result.stderr
            evidence = json.loads((runtime / "evidence/bundled-server-startup.json").read_text())
            assert evidence == {"status": "exited_before_ready", "child_exit": 2}
            assert sorted(path.name for path in fixture.iterdir()) == ["keep"]
            assert not (runtime / "bundled-server-oidc.pid").exists()
        print(f"Actual workflow blocks: {scenario} PASS")

with tempfile.TemporaryDirectory(prefix="qa-native-eligibility-") as name:
    runtime = Path(name)
    indexed = {step.get("id"): step for step in steps}
    independent = indexed["reviewed_batch"]
    login = indexed["oidc_login"]
    fixture = indexed["oidc_fixture"]
    assert fixture["continue-on-error"] is True
    outcomes = {"oidc_storage": "success", "oidc_cli": "success", "oidc_compiler": "success", "oidc_access": "success", "oidc_fixture": "failure"}
    inputs = {
        "reviewed_batch": True,
        "bundled_server_oidc": True,
        "recovery_only": False,
        "local_workspace_only": False,
        "focused_oidc_login_only": False,
    }

    def eligible(step):
        condition = step["if"].removeprefix("${{ ").removesuffix(" }}")
        for term in condition.split(" && "):
            if term == "always()":
                continue
            if term.startswith("steps."):
                ref, expected = term.split(" == ")
                _, key, prop = ref.split(".")
                assert prop == "outcome"
                if outcomes[key] != expected.strip("'"):
                    return False
            else:
                assert term.lstrip("!").startswith("inputs."), term
                key = term.split(".")[1]
                if inputs[key] == term.startswith("!"):
                    return False
        return True

    capability = next(step for step in steps if step.get("name") == "Require native compiler and headed Accessibility before provisioning")
    assert steps.index(capability) < next(i for i, step in enumerate(steps) if step.get("name") == "Record signed macOS release provenance")
    for compiler, access, expected in (("success", "success", 0), ("success", "failure", 1), ("failure", "skipped", 1)):
        probe = subprocess.run(["bash", "-c", capability["run"]], cwd=ROOT, capture_output=True,
                               env={**os.environ, "QA_EARLY_OIDC_COMPILER": compiler, "QA_EARLY_OIDC_ACCESS": access})
        assert probe.returncode == expected
    print("Capability-first gate runs before provisioning and refuses compiler/Accessibility failure")
    assert eligible(fixture)
    outcomes["oidc_storage"] = "failure"
    assert eligible(fixture)
    access = indexed["oidc_access"]
    outcomes["oidc_compiler"] = "failure"
    assert not eligible(access)
    outcomes["oidc_compiler"] = "success"
    assert eligible(access)
    outcomes["oidc_access"] = "failure"
    assert not eligible(fixture) and eligible(independent)
    outcomes["oidc_access"] = "success"
    assert not eligible(login)
    assert eligible(independent)
    outcomes["oidc_fixture"] = "success"
    assert eligible(login) and eligible(independent)
    inputs["bundled_server_oidc"] = False
    assert not eligible(login) and eligible(independent)
    plan = json.loads(subprocess.check_output(
        ["python3", "qa/desktop/run-reviewed-batch.py"], cwd=ROOT))
    assert all(stage["id"] != "post-login-menu-reopen" for stage in plan["stages"])
    inputs["bundled_server_oidc"] = True
    inputs["focused_oidc_login_only"] = True
    assert eligible(login) and not eligible(independent)
    inputs["focused_oidc_login_only"] = False
    assert eligible(login) and eligible(independent)
    inputs["recovery_only"] = True
    assert not eligible(login) and not eligible(independent)
    inputs["recovery_only"] = False
    inputs["local_workspace_only"] = True
    assert not eligible(login) and not eligible(independent)

    login_env = dict(os.environ, QA_RUNTIME=name,
                     QA_DESKTOP_NORMAL_LOGIN_ORIGIN_FILE=str(runtime / "missing-origin"))
    missing_origin = subprocess.run(["bash", "-c", login["run"]], cwd=ROOT,
                                    env=login_env, capture_output=True)
    assert missing_origin.returncode == 1
    menu = runtime / "evidence/post-login-menu-reopen.json"
    assert json.loads(menu.read_text())["cases"][0]["actual"]["reason"] == "login_origin_unavailable"
    login_env["QA_DESKTOP_NORMAL_LOGIN_ORIGIN"] = "http://127.0.0.1:18080"

    def assert_menu_blocked(reason):
        subprocess.run(["bash", "qa/desktop/post-login-menu-reopen.sh"], cwd=ROOT, env=login_env, check=True)
        case = json.loads(menu.read_text())["cases"][0]
        assert case["status"] == "blocked" and case["actual"]["reason"] == reason

    assert_menu_blocked("verified_normal_signin_unavailable")
    signin = runtime / "native-normal-server-signin"
    signin.mkdir()
    (signin / "relaunch-readback.json").write_text('{"status":"verified"}')
    early_receipt = runtime / "evidence/normal-server-signin-receipt.json"
    early_receipt.write_text('{"schema_version":2,"status":"passed","authenticatedWorkspaceReadbackVerified":true}')
    assert_menu_blocked("fixture_readback_prerequisites_unavailable")
    early_receipt.unlink()
    print("Post-login matrix: normal batch excludes menu reopen; explicit login reports missing prerequisites")
    verdict = next(step for step in steps if step.get("name") == "Record independent native and OIDC step verdicts")
    env = dict(os.environ, QA_RUNTIME=name, OIDC_STORAGE="success", OIDC_CLI="success",
               OIDC_COMPILER="success", OIDC_ACCESS="success", OIDC_FIXTURE="failure", OIDC_LOGIN="skipped", NATIVE_BATCH="success",
               GITHUB_STEP_SUMMARY=str(runtime / "summary"))
    subprocess.run(["bash", "-c", verdict["run"]], cwd=ROOT, env=env, check=True)
    report = json.loads((runtime / "evidence/native-step-verdicts.json").read_text())
    assert report["visible_oidc_login"] == {"status": "blocked", "prerequisites": ["fixture"]}
    assert report["independent_native_batch"]["status"] == "success"
    assert "Visible OIDC login: blocked" in (runtime / "summary").read_text()
    upload = next(index for index, step in enumerate(steps) if "actions/upload-artifact@" in step.get("uses", ""))
    gate = steps[upload + 1]
    assert gate["name"] == "Enforce required visible OIDC outcome after evidence upload"
    assert "always()" in gate["if"] and "inputs.bundled_server_oidc" in gate["if"]
    failure = subprocess.run(["bash", "-c", gate["run"]], cwd=ROOT, env=env, capture_output=True)
    assert failure.returncode == 1 and b"Independent evidence was retained" in failure.stderr
    assert (runtime / "evidence/native-step-verdicts.json").is_file()
    env.update(OIDC_FIXTURE="success", OIDC_LOGIN="success")
    subprocess.run(["bash", "-c", verdict["run"]], cwd=ROOT, env=env, check=True)
    receipt = runtime / "evidence/normal-server-signin-receipt.json"
    receipt.write_text('{"status":"inconclusive"}')
    inconclusive = subprocess.run(["bash", "-c", gate["run"]], cwd=ROOT, env=env, capture_output=True)
    assert inconclusive.returncode == 1
    receipt.write_text('{"status":"passed"}')
    legacy = subprocess.run(["bash", "-c", gate["run"]], cwd=ROOT, env=env, capture_output=True)
    assert legacy.returncode == 1
    receipt.write_text('{"schema_version":2,"status":"passed","authenticatedWorkspaceReadbackVerified":true}')
    subprocess.run(["bash", "-c", gate["run"]], cwd=ROOT, env=env, check=True)
    print("Required OIDC fails only after evidence upload unless a final passing receipt exists")
    print("Simulated OIDC failure: login blocked, reviewed batch eligible, independent verdicts recorded")

with tempfile.TemporaryDirectory(prefix="qa-storage-diagnostic-") as name:
    runtime = Path(name)
    for directory in ("evidence", "config", "logs"):
        (runtime / directory).mkdir()
    fake = runtime / "weed"
    fake.write_text("#!/bin/sh\nprintf '%s\\n' 'listen unix: name too long, fixture-secret-must-not-leave-log' >&2\nexit 17\n")
    fake.chmod(0o700)
    metadata = {
        "version": "4.55", "platform": "darwin-arm64", "binary_sha256": "a" * 64,
        "archive_sha256": "b" * 64, "local_path": "fixture-secret-must-not-leave-log",
    }
    (runtime / "evidence/seaweedfs-provenance.json").write_text(json.dumps(metadata))
    body = """
set -euo pipefail
root="$QA_RUNTIME"
s3="$root/weed"
s3_access=synthetic
s3_secret=synthetic
master_port=1 master_grpc_port=2 volume_port=3 volume_grpc_port=4
filer_port=5 filer_grpc_port=6 s3_port=7 s3_grpc_port=8
source qa/desktop/bundled-seaweedfs.sh
start_bundled_seaweedfs
"""
    result = subprocess.run(["bash", "-c", body], cwd=ROOT, env=dict(os.environ, QA_RUNTIME=name),
                            capture_output=True, text=True, timeout=10)
    assert result.returncode == 1, result.stderr
    receipt = (runtime / "evidence/seaweedfs-startup-failure.json").read_text()
    report = json.loads(receipt)
    assert report["child_exit"] == 17 and report["phase"] == "listener"
    assert report["classification"] == ["unix_socket_path"]
    assert set(report["verified_binary"]) == {"version", "platform", "binary_sha256", "archive_sha256"}
    assert "fixture-secret-must-not-leave-log" not in receipt + result.stderr
    print("Storage early exit: real service wrapper records allowlisted diagnostics without raw log text")
