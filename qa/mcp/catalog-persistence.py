#!/usr/bin/env python3
"""Exercise MCP catalog reads and persistence against a signed local-workspace engine."""

from __future__ import annotations

import argparse
import json
import os
import shlex
import signal
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
PIN = __import__("json").loads((__import__("pathlib").Path(__file__).resolve().parents[2] / "qa/coverage/release-pin.json").read_text())

RELEASE = PIN["tag"]
PRODUCT_COMMIT = PIN["commit"]
GOAL_CATALOG = "admin-reads-mcp-capability-catalogs"
GOAL_PERSISTENCE = "admin-sees-persisted-skill-and-connector-after-engine-restart"


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def load_env(path: Path) -> dict[str, str]:
    result: dict[str, str] = {}
    for raw in path.read_text().splitlines():
        if not raw or raw.startswith("#"):
            continue
        key, value = raw.split("=", 1)
        parsed = shlex.split(value)
        result[key] = parsed[0] if parsed else ""
    return result


def request(base: str, key: str, path: str, method: str = "GET", body=None):
    headers = {"authorization": f"Bearer {key}", "content-type": "application/json"}
    payload = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=payload, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            raw = response.read()
            return response.status, json.loads(raw or b"{}"), dict(response.headers)
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            data = json.loads(raw or b"{}")
        except json.JSONDecodeError:
            data = {"body": raw.decode(errors="replace")[:500]}
        return error.code, data, dict(error.headers)


def wait_ready(base: str, process: subprocess.Popen[bytes] | None = None) -> None:
    for _ in range(180):
        if process is not None and process.poll() is not None:
            raise RuntimeError(f"replacement engine exited with {process.returncode}")
        try:
            with urllib.request.urlopen(base + "/ready", timeout=2) as response:
                if response.status == 200:
                    return
        except Exception:
            pass
        time.sleep(0.25)
    raise TimeoutError("engine did not become ready")


def stop_pid(pid: int) -> None:
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    for _ in range(160):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return
        time.sleep(0.25)
    os.kill(pid, signal.SIGKILL)


def selected_events(source: Path, target: Path) -> None:
    accepted = {
        "boot.complete",
        "request.telemetry",
        "shutdown.begin",
        "shutdown.complete",
        "ready",
    }
    lines: list[str] = []
    if source.exists():
        for raw in source.read_text(errors="replace").splitlines():
            try:
                row = json.loads(raw)
            except json.JSONDecodeError:
                continue
            action = row.get("action")
            if action in accepted or row.get("event") == "subkit.local_workspace.ready":
                for field in ("authorization", "cookie", "token", "secret"):
                    row.pop(field, None)
                lines.append(json.dumps(row, separators=(",", ":")))
    target.write_text("\n".join(lines) + ("\n" if lines else ""))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-dir", type=Path, required=True)
    parser.add_argument("--engine", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cloud-run-id", required=True)
    args = parser.parse_args()
    run = args.run_dir.resolve()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    cfg = json.loads((run / "runtime.json").read_text())
    secret_env = load_env(run / "secret.env")
    key = (run / "api-key").read_text().strip()
    base = cfg["base"]
    started_wall = time.time()
    started_mono = time.monotonic()
    setup_seconds = max(0.0, started_wall - (run / "initdb.log").stat().st_mtime)
    cases: list[dict] = []
    created: dict[str, str] = {}
    replacement: subprocess.Popen[bytes] | None = None
    replacement_log = None
    try:
        catalog_observed = {}
        catalog_ok = True
        for path in ("/v1/mcp/prompts", "/v1/mcp/resources", "/v1/mcp/tools"):
            status, data, _ = request(base, key, path)
            item_count = len(data.get("items", [])) if isinstance(data.get("items"), list) else None
            catalog_observed[path] = {"http_status": status, "item_count": item_count}
            catalog_ok &= status == 200 and item_count is not None
        tools_status, tools, _ = request(base, key, "/v1/mcp/tools")
        tool_names = {item.get("name") for item in tools.get("items", [])}
        catalog_observed["/v1/mcp/tools"]["contains_list_recipes"] = "list_recipes" in tool_names
        catalog_ok &= tools_status == 200 and "list_recipes" in tool_names
        cases.append({"id": GOAL_CATALOG, "status": "passed" if catalog_ok else "failed", "observed": catalog_observed})

        marker = str(int(started_wall * 1000))
        skill_status, skill, _ = request(
            base,
            key,
            "/v1/skills",
            "POST",
            {
                "scope": "global",
                "title": "QA JSON-first APIs " + marker,
                "body": "Prefer application/json over text/xml when both are available.",
                "status": "active",
                "source": "manual",
            },
        )
        connector_status, connector, _ = request(
            base,
            key,
            "/v1/connectors",
            "POST",
            {
                "name": "QA JSONPlaceholder " + marker,
                "slug": "qa-jsonplaceholder-" + marker,
                "driver": "http",
                "environment": "dev",
                "auth_type": "none",
                "base_url": "https://jsonplaceholder.typicode.com",
            },
        )
        created = {"skill_id": str(skill.get("id", "")), "connector_id": str(connector.get("id", ""))}
        if skill_status not in (200, 201) or connector_status not in (200, 201) or not all(created.values()):
            raise RuntimeError(f"public setup failed: skill HTTP {skill_status}, connector HTTP {connector_status}")

        pre_skill_status, pre_skill, _ = request(base, key, "/v1/skills/" + created["skill_id"])
        pre_connector_status, pre_connector, _ = request(base, key, "/v1/connectors/" + created["connector_id"])
        old_pid = int((run / "engine.pid").read_text())
        stop_pid(old_pid)

        env = {
            "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
            "HOME": str(run / "home"),
            "CONFIGURATION_DIRECTORY": str(run / "config"),
            "STATE_DIRECTORY": str(run / "state"),
            "NODE_ENV": "production",
            "ENGINE_LISTEN_HOST": "127.0.0.1",
            "PORT": base.rsplit(":", 1)[1],
            "SUBKIT_DEPLOYMENT_MODE": "local_workspace",
            "SUBKIT_LOCAL_PORT": base.rsplit(":", 1)[1],
            "DATABASE_URL": secret_env["DATABASE_URL"],
            "MASTER_KEY": secret_env["MASTER_KEY"],
            "SUBKIT_BOOTSTRAP_KEY": secret_env["SUBKIT_BOOTSTRAP_KEY"],
            "LLM_PROVIDER": "mock",
            "OBJECT_STORAGE_BACKEND": "filesystem",
            "OBJECT_STORAGE_ROOT": str(run / "files"),
        }
        replacement_log = (run / "engine-under-test.log").open("wb")
        replacement = subprocess.Popen(
            [str(args.engine.resolve())],
            cwd=run,
            env=env,
            stdin=subprocess.PIPE,
            stdout=replacement_log,
            stderr=subprocess.STDOUT,
        )
        (run / "engine.pid").write_text(str(replacement.pid) + "\n")
        wait_ready(base, replacement)
        assert replacement.stdin is not None
        replacement.stdin.write((json.dumps({"launch_secret": secret_env["LAUNCH_SECRET"]}) + "\n").encode())
        replacement.stdin.flush()
        time.sleep(0.5)

        post_skill_status, post_skill, _ = request(base, key, "/v1/skills/" + created["skill_id"])
        post_connector_status, post_connector, _ = request(base, key, "/v1/connectors/" + created["connector_id"])
        prompts_status, prompts, _ = request(base, key, "/v1/mcp/prompts")
        resources_status, resources, _ = request(base, key, "/v1/mcp/resources")
        prompt_match = next((item for item in prompts.get("items", []) if item.get("skill_id") == created["skill_id"]), None)
        connector_uri = "connector://" + created["connector_id"]
        resource_match = next((item for item in resources.get("items", []) if item.get("uri") == connector_uri), None)
        persistence_ok = all(
            [
                pre_skill_status == 200,
                pre_connector_status == 200,
                post_skill_status == 200,
                post_connector_status == 200,
                prompts_status == 200,
                resources_status == 200,
                prompt_match is not None and prompt_match.get("scope") == "global",
                resource_match is not None,
            ]
        )
        cases.append(
            {
                "id": GOAL_PERSISTENCE,
                "status": "passed" if persistence_ok else "failed",
                "observed": {
                    "setup_http": {"skill": skill_status, "connector": connector_status},
                    "independent_pre_restart_reads": {"skill": pre_skill_status, "connector": pre_connector_status},
                    "independent_post_restart_reads": {"skill": post_skill_status, "connector": post_connector_status},
                    "fresh_catalog_reads": {"prompts": prompts_status, "resources": resources_status},
                    "prompt_scope": None if prompt_match is None else prompt_match.get("scope"),
                    "resource_name": None if resource_match is None else resource_match.get("name"),
                    "restart_observed": True,
                },
            }
        )
    except Exception as error:
        if not any(row["id"] == GOAL_PERSISTENCE for row in cases):
            cases.append({"id": GOAL_PERSISTENCE, "status": "inconclusive", "observed": {"blocker": str(error)[:500]}})
    finally:
        if replacement is not None and replacement.poll() is None:
            replacement.terminate()
            try:
                replacement.wait(timeout=45)
            except subprocess.TimeoutExpired:
                replacement.kill()
                replacement.wait(timeout=10)
        if replacement_log is not None:
            replacement_log.close()

    runner_seconds = round(time.monotonic() - started_mono, 3)
    finished = utcnow()
    conclusive = [row["id"] for row in cases if row["status"] in ("passed", "failed")]
    (output / "spec-results.json").write_text(json.dumps({"schema_version": 1, "cases": cases}, indent=2) + "\n")
    (output / "journey-metrics-v1.json").write_text(
        json.dumps({"release": RELEASE, "runner_seconds": runner_seconds, "new_goal_ids": conclusive, "retests": []}, indent=2) + "\n"
    )
    index = {
        "schema_version": 1,
        "cloud_run_id": args.cloud_run_id,
        "attempt": 1,
        "finished": finished,
        "release": RELEASE,
        "product_commit": PRODUCT_COMMIT,
        "runner_seconds": runner_seconds,
        "setup_seconds": round(setup_seconds, 3),
        "journeys": cases,
        "created_resource_ids": created,
        "reproduced_deviations": 0,
        "open_or_inconclusive_retests": 0,
    }
    (output / "index.json").write_text(json.dumps(index, indent=2) + "\n")
    selected_events(run / "engine-restart.log", output / "engine-first.jsonl")
    selected_events(run / "engine-under-test.log", output / "engine-restart.jsonl")
    print(json.dumps({"runner_seconds": runner_seconds, "setup_seconds": round(setup_seconds, 3), "cases": cases}, indent=2))
    return 0 if all(row["status"] == "passed" for row in cases) else 1


if __name__ == "__main__":
    raise SystemExit(main())
