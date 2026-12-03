#!/usr/bin/env python3
"""Mechanical preflight for the manual native batch, with no native runtime."""
from pathlib import Path
import re
import subprocess
import sys

import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github/workflows"
SCRIPT = re.compile(r"qa/[\w/.-]+\.sh")
HEREDOC = re.compile(r"<<[\"']?(?P<language>PY|NODE)[\"']?(?=[ \t\n;&)]).*?\n", re.M)


def clean(command, *, source=None, label):
    result = subprocess.run(command, cwd=ROOT, input=source, text=True, capture_output=True)
    if result.returncode or result.stderr:
        output = ""
        if label in {"mocked Desktop", "fixture ownership and teardown", "Swift driver isolation"}:
            # These tests use synthetic inputs. Exclude unexpected output and
            # bound the retained excerpt even if a subprocess misbehaves.
            safe = [line for line in result.stdout.splitlines()
                    if re.fullmatch(r"[A-Za-z0-9 {}\"_.,:;=+()/-]{1,200}", line)
                    and not re.search(r"[A-Za-z0-9_=-]{32,}|https?[:/]", line)]
            if safe:
                output = "\nTest stdout:\n" + "\n".join(safe[-12:])
        raise RuntimeError(f"{label}: exit={result.returncode}\n{result.stderr[-4000:]}{output}")
    if result.stdout:
        print(result.stdout.rstrip())


def need(condition, message):
    if not condition:
        raise ValueError(message)


def check_body(label, source):
    clean(["bash", "-n"], source=source, label=label)
    lines = iter(enumerate(source.splitlines(keepends=True), 1))
    for line, text in lines:
        match = HEREDOC.search(text)
        if not match:
            continue
        delimiter = match["language"]
        body = []
        for _, text in lines:
            if text.rstrip("\n") == delimiter:
                break
            body.append(text)
        else:
            raise ValueError(f"{label}:{line}: missing {delimiter} terminator")
        embedded = "".join(body)
        if delimiter == "PY":
            compile(embedded, f"{label}:{line}", "exec")
        else:
            clean(["node", "--check"], source=embedded, label=f"{label}:{line}")


def main():
    scripts = {"qa/desktop/test_prepare_signed_desktop_bundle.sh"}
    for name in ("manual-native-macos.yml", "desktop-support.yml"):
        doc = yaml.safe_load((WORKFLOWS / name).read_text())
        if name.startswith("manual"):
            need(doc["jobs"]["desktop-support"]["needs"] == "resolve", "macOS must depend on Linux resolve")
            need(doc["jobs"]["resolve"]["runs-on"].startswith("ubuntu"), "resolve must run on Linux")
            trigger = doc.get("on", doc.get(True))
            inputs = trigger["workflow_dispatch"]["inputs"]
            need("focused_oidc_login_only" in inputs, "focused OIDC dispatch input missing")
            resolve = doc["jobs"]["resolve"]["steps"][-1]["run"]
            need("QA_FOCUSED_OIDC_LOGIN_ONLY" in resolve and "Focused OIDC login requires" in resolve,
                 "focused OIDC selection guard missing")
            forwarded = doc["jobs"]["desktop-support"]["with"]
            need(forwarded.get("focused_oidc_login_only") == "${{ inputs.focused_oidc_login_only }}",
                 "focused OIDC input is not forwarded")
        else:
            job = doc["jobs"]["support-export"]
            steps = job["steps"]
            expected = ("compile-native-drivers.sh", "--check-accessibility", "QA_EARLY_OIDC_ACCESS",
                        "qa/release.py prepare", "prepare-signed-desktop-bundle.sh", "prepare-seaweedfs.py",
                        "QA_CLI=%s", "bundled-server-oidc-fixture.sh", "normal-desktop-signin.sh", "pid_file=")
            need(job["runs-on"] == "macos-15"
                 and job["timeout-minutes"] == "${{ inputs.focused_oidc_login_only && 10 || 18 }}",
                 "native runner or timeout changed (focused sign-in 10 minutes, otherwise 18)")
            need(steps[1].get("id") == "native_preflight" and "AXIsProcessTrusted" in steps[1]["run"]
                 and "if" not in steps[1], "unconditional native Accessibility preflight must run first")
            need(all(fragment in step.get("run", "") for fragment, step in zip(expected, steps[2:12], strict=True)),
                 "native fixture step order changed")
            need(all(step["if"].startswith(steps[2]["if"].removesuffix(" }}"))
                     for step in (steps[3], *steps[6:11])) and "always()" in steps[11]["if"],
                 "native fixture guards or teardown changed")
            need("inputs.release" in job["env"]["QA_RELEASE"] and "github.workspace" in job["env"]["QA_RUNTIME"],
                 "release or runtime environment missing")
            origin = steps[10]["env"]["QA_DESKTOP_NORMAL_LOGIN_ORIGIN_FILE"]
            need(origin.endswith("/.runtime/bundled-server-oidc/engine-origin"), "fixture origin handoff changed")
            trigger = doc.get("on", doc.get(True))
            focused = trigger["workflow_call"]["inputs"].get("focused_oidc_login_only")
            need(isinstance(focused, dict) and focused.get("default") is False,
                 "focused OIDC reusable-workflow input missing")
            reviewed = next(step for step in steps if step.get("id") == "reviewed_batch")
            need("!inputs.focused_oidc_login_only" in reviewed.get("if", ""),
                 "focused OIDC mode must skip the unrelated reviewed batch")
            cli = next(step for step in steps if "Verify the released Apple Silicon CLI" in step.get("name", ""))
            need("!inputs.focused_oidc_login_only" in cli.get("if", ""),
                 "focused OIDC mode must skip the unrelated CLI stage")
        for job in doc["jobs"].values():
            for index, step in enumerate(job.get("steps", ())):
                if "run" in step:
                    source = re.sub(r"\$\{\{.*?\}\}", "github_expression", step["run"])
                    check_body(f"{name} step {index + 1}", source)
                    scripts.update(SCRIPT.findall(source))

    fixture = (ROOT / "qa/desktop/bundled-server-oidc-fixture.sh").read_text()
    materializer = (ROOT / "qa/desktop/prepare-signed-desktop-bundle.sh").read_text()
    runtime_oidc = (ROOT / "qa/desktop/configure-runtime-oidc.sh").read_text()
    startup = (ROOT / "qa/desktop.sh").read_text()
    for binding in ("QA_DESKTOP_APP", "QA_DESKTOP_RELEASE_VERIFIED"):
        need(binding in fixture and binding in materializer, f"fixture handoff missing {binding}")
    for binding in ("QA_RUNTIME", "QA_S3_BINARY", "QA_CLI", "engine-origin", "127.0.0.1"):
        need(binding in fixture, f"fixture binding missing {binding}")
    need("QA_FIXTURE_ROOT" in runtime_oidc and "bundled-server-runtime-auth.json" in runtime_oidc,
         "runtime OIDC fixture contract missing")
    need("startup-window.swift" in startup and "verify-startup-events.py" in startup,
         "current-process startup proof missing")
    need("snapshot-startup-logs.py" in startup and "collect-startup-logs.py" in startup,
         "Electron log delta proof missing")
    need('HOME="$log_home"' not in startup and '--exclusive-main-pid "$pid"' in startup,
         "startup proof must not repurpose HOME and must bind the current PID")
    need('log_dir="$HOME/Library/Logs/SubKit"' in startup,
         "tagged Electron default SubKit log directory missing")
    checked = set()
    while scripts - checked:
        name = sorted(scripts - checked)[0]
        path = ROOT / name
        need(path.is_file(), f"shell helper missing: {name}")
        source = path.read_text()
        need(source.startswith("#!") and "bash" in source.splitlines()[0], f"{name}: missing Bash file prefix")
        check_body(name, source)
        scripts.update(SCRIPT.findall(source))
        checked.add(name)
    clean(["bash", "qa/desktop/test_prepare_signed_desktop_bundle.sh"], label="mocked Desktop")
    clean([sys.executable, "qa/desktop/test-fixture-workflow.py"], label="fixture ownership and teardown")
    clean([sys.executable, "qa/desktop/test-swift-driver-isolation.py"], label="Swift driver isolation")
    clean([sys.executable, "qa/desktop/test-signin-navigation.py"], label="native sign-in snapshot replay")
    clean([sys.executable, "qa/desktop/test-startup-evidence.py"], label="isolated startup evidence")
    clean([sys.executable, "qa/desktop/test-normal-server-signin-receipt.py", "--preflight"], label="native sign-in receipt")
    clean([sys.executable, "qa/desktop/test-fixture-bound-workspace-readback.py"], label="fixture-bound workspace readback")
    print(f"Native workflow wiring and {len(checked)} referenced Bash scripts passed")


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, SyntaxError) as error:
        sys.exit(str(error))
