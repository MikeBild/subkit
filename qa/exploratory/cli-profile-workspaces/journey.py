"""Verify signed CLI profile routing against two disposable released Engines."""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

import pexpect

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "lib"))
from subject_version import subject_identity


RUNTIME = Path(os.environ["QA_RUNTIME"])
CLI = RUNTIME / "subkit-linux-x64"
EVIDENCE = RUNTIME / "evidence"
SLUG = "shift-dispatch"
TITLE = "Shift dispatch"
RELEASE_TAG, ENGINE_VERSION = subject_identity(os.environ)
report = {"release": RELEASE_TAG, "goals": [], "cli": []}
private_keys = []


def env_values(file):
    return dict(line.split("=", 1) for line in file.read_text().splitlines())


def read_http(base, path, expected, key=None, body=None):
    assert urlsplit(base).hostname == "127.0.0.1"
    headers = {"Authorization": "Bearer " + key} if key else {}
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(
        base + path, json.dumps(body).encode() if body is not None else None, headers,
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        assert response.status == expected
        return json.load(response)


def workspace(label):
    env = env_values(RUNTIME / f"{label}.env")
    base = "http://127.0.0.1:" + env["SUBKIT_HOST_PORT"]
    assert read_http(base, "/ready", 200)["version"] == ENGINE_VERSION
    boot = read_http(base, "/v1/bootstrap/complete", 200, body={
        "token": env["SUBKIT_BOOTSTRAP_KEY"], "admin_email": f"shift-{label}@example.test",
        "tenant_name": f"Synthetic shift {label}", "llm_provider": "mock", "llm_api_key": "mock",
    })
    key = boot["api_key"]
    private_keys.append(key)
    description = f"Independent routing marker for shift {label.upper()}."
    created = read_http(base, "/v1/workflows", 201, key, {
        "name": TITLE, "slug": SLUG, "description": description,
        "input_schema": {"type": "object"},
        "steps": [{"id": "handoff", "kind": "transform", "language": "javascript",
                   "expression": f"return {{ result_markdown: {json.dumps(description)} }};"}],
    })
    expected = {"id": created["id"], "name": TITLE, "slug": SLUG, "description": description}
    observed = read_http(base, f"/v1/workflows/{created['id']}", 200, key)
    assert {field: observed[field] for field in expected} == expected
    return base, key, expected


def safe_output(text):
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)
    for key in private_keys:
        text = text.replace(key, "[masked]")
    return text


def run(environment, *args, stdout=True):
    proc = subprocess.Popen([str(CLI), *args], env=environment, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        out, err = proc.communicate(timeout=30)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.communicate()
        raise RuntimeError(f"CLI {args[0]} timed out") from None
    masked = ["[masked]" if index and args[index - 1] == "--api-key" else arg
              for index, arg in enumerate(args)]
    trace = {"argv": masked, "pid": proc.pid, "exit": proc.returncode}
    if stdout:
        trace.update(stdout=safe_output(out), stderr=safe_output(err))
    report["cli"].append(trace)
    assert proc.returncode == 0, f"CLI {masked!r} exited {proc.returncode}"
    return out


def inspect_route(environment, fixture, selection):
    base, key, wanted = fixture
    rows = json.loads(run(environment, "workflows", "list", "--flat", "--json", stdout=False))
    if isinstance(rows, dict):
        rows = rows["items"]
    matches = [row for row in rows if row.get("slug") == SLUG]
    assert len(matches) == 1
    observed = json.loads(run(environment, "workflows", "get", matches[0]["id"], stdout=False))
    independent = read_http(base, f"/v1/workflows/{wanted['id']}", 200, key)
    result = {"selection": selection, "origin": base,
              "listed_id": matches[0]["id"],
              "cli": {field: observed[field] for field in wanted},
              "independent_http": {field: independent[field] for field in wanted}}
    report.setdefault("routes", []).append(result)
    assert result["listed_id"] == wanted["id"]
    assert result["cli"] == result["independent_http"] == wanted


def confirm_delete(environment, name):
    child = pexpect.spawn(str(CLI), ["profile", "delete", name], env=environment,
                          encoding="utf-8", timeout=15)
    try:
        child.expect_exact(f'Delete profile "{name}"?')
        prompt = child.before + child.after
        child.send("y")
        child.expect(pexpect.EOF)
        receipt = safe_output(prompt + child.before)
    finally:
        child.close(force=True)
    report["cli"].append({"argv": ["profile", "delete", name], "pid": child.pid,
                          "exit": child.exitstatus, "confirmed": True, "stdout": receipt})
    assert child.exitstatus == 0 and f'profile "{name}" deleted' in receipt


def test(environment, fixtures):
    for name, (base, key, _) in fixtures.items():
        run(environment, "login", "--engine-url", base, "--profile", name, "--api-key", key)
    active = {"id": "switch-active-profile-with-colliding-workflow", "status": "inconclusive"}
    report["goals"].append(active)
    for name in ("north", "south", "north"):
        run(environment, "profile", "use", name)
        show = run(environment, "profile", "show")
        assert f"{name} (active)" in show and fixtures[name][0] in show
        inspect_route(environment, fixtures[name], name)
    active["status"] = "passed"

    retirement = {"id": "retire-active-profile-and-continue-in-surviving-workspace", "status": "inconclusive"}
    report["goals"].append(retirement)
    confirm_delete(environment, "north")
    listing = run(environment, "profile", "list")
    show = run(environment, "profile", "show")
    assert "north" not in listing and "south" in listing
    assert "default (active)" in show and "api_key      (missing)" in show
    retirement["fallback_with_placeholder"] = "default"
    run(environment, "profile", "use", "south")
    inspect_route(environment, fixtures["south"], "south manually selected after first deletion")

    # Remove the initial placeholder using the released confirmation flow.
    confirm_delete(environment, "default")
    base, key, _ = fixtures["north"]
    run(environment, "login", "--engine-url", base, "--profile", "north", "--api-key", key)
    run(environment, "profile", "use", "north")
    confirm_delete(environment, "north")
    listing = run(environment, "profile", "list")
    show = run(environment, "profile", "show")
    assert "north" not in listing and "default" not in listing and "south (active)" in show
    inspect_route(environment, fixtures["south"], "sole survivor automatically selected")
    retirement["fallback_without_placeholder"] = "south"
    base, key, expected = fixtures["north"]
    unchanged = read_http(base, f"/v1/workflows/{expected['id']}", 200, key)
    retirement["retired_remote_workflow_intact"] = all(unchanged[field] == value for field, value in expected.items())
    assert retirement["retired_remote_workflow_intact"]
    retirement["status"] = "passed"


if __name__ == "__main__":
    with CLI.open("rb") as binary:
        report["binary_sha256"] = hashlib.file_digest(binary, "sha256").hexdigest()
    try:
        fixtures = {"north": workspace("a"), "south": workspace("b")}
        assert fixtures["north"][2]["id"] != fixtures["south"][2]["id"]
        with tempfile.TemporaryDirectory(prefix="cli-home-", dir=RUNTIME) as directory:
            home = Path(directory)
            config = home / ".subkit"
            config.mkdir(mode=0o700)
            (config / "settings.json").write_text('{"updateCheck":false}\n')
            test({"HOME": directory, "PATH": os.defpath, "LANG": "C.UTF-8", "TERM": "xterm",
                  "NO_COLOR": "1", "NO_PROXY": "127.0.0.1,localhost"}, fixtures)
    except Exception as exc:
        report["error"] = safe_output(str(exc)).split("\n")[0]
        raise SystemExit(report["error"] or type(exc).__name__) from None
    finally:
        (EVIDENCE / "cli-workspace-journey.json").write_text(json.dumps(report, indent=2) + "\n")
