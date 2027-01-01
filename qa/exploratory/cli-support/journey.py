"""Exercise the signed CLI with a synthetic, disposable loopback engine."""
import datetime as dt
from http.client import HTTPException
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "cloud"))
from doctor_observation import baseline_observation
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "lib"))
from subject_version import subject_identity

runtime = Path(os.environ["QA_RUNTIME"])
base = os.environ["QA_BASE"]
assert urlsplit(base).hostname == "127.0.0.1"
binary = runtime / "subkit-linux-x64"
secret = os.environ["SUBKIT_API_KEY"]
canary = "wf_live_qa_support_canary_invalid_v1216"
assert secret != canary
evidence = runtime / "evidence"
evidence.mkdir(exist_ok=True)
release, engine_version = subject_identity(os.environ)
record = {"release": release, "persona": "support engineer", "goals": [], "commands": []}
raw_presence = {"issued_key": False, "invalid_canary": False}


def scrub(text, *, track=True):
    for name, value in [("issued_key", secret), ("invalid_canary", canary)]:
        if track:
            raw_presence[name] |= value in text
        text = text.replace(value, "[redacted]")
    return re.sub(r"wf_live_[\w-]{8,}", "[redacted]", text)


def cli(args, expected_exit=None, *, parse=None, key=None):
    command = [str(binary), *args]
    env = environment.copy()
    if key is not None:
        env["SUBKIT_API_KEY"] = key
    result = subprocess.run(command, env=env, capture_output=True, text=True, timeout=40)
    stdout, stderr = scrub(result.stdout), scrub(result.stderr)
    record["commands"].append({"argv": [scrub(arg, track=False) for arg in args], "exit": result.returncode,
                               "stdout_length": len(stdout), "stderr_length": len(stderr)})
    if args == ["doctor", "--json"] and "baseline" not in record:
        # Preserve the first observation even if the exit or JSON assertion below fails.
        baseline = {"exit": result.returncode}
        try:
            parsed = json.loads(stdout)
        except ValueError:
            parsed = None
        if isinstance(parsed, dict) and isinstance(parsed.get("checks"), list):
            baseline["checks"] = {row["name"]: row.get("status") for row in parsed["checks"]
                                  if isinstance(row, dict) and isinstance(row.get("name"), str)}
        record.update(baseline_observation(baseline))
        if result.returncode != expected_exit or (isinstance(parsed, dict) and parsed.get("overall") != "ok"):
            try:
                status, setup, _ = http("/v1/diagnostics/setup", key=secret)
                if status == 200 and isinstance(setup, dict) and isinstance(setup.get("sections"), dict):
                    baseline["sections"] = {name: row.get("status") for name, row in setup["sections"].items()
                                            if isinstance(row, dict)}
                    record.update(baseline_observation(baseline))
            except (HTTPException, OSError, ValueError):
                pass  # The independent read must not replace the original assertion.
    if expected_exit is not None:
        assert result.returncode == expected_exit, args
    if parse == "json":
        return json.loads(stdout)
    return stdout


def http(path, *, key=None, method="GET", body=None):
    headers = {"Content-Type": "application/json"}
    if key is not None:
        headers["Authorization"] = "Bearer " + key
    request = Request(base + path, headers=headers, method=method,
                      data=None if body is None else json.dumps(body).encode())
    try:
        response = urlopen(request, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        return response.code, json.loads(response.read()), response.headers.get("X-Trace-Id")


def independent_health():
    live_code, live, _ = http("/health")
    ready_code, ready, _ = http("/ready")
    assert (live_code, ready_code, ready["status"]) == (200, 200, "ready")
    assert live["version"] == engine_version
    return {"health_http": live_code, "ready_http": ready_code, "ready_status": ready["status"],
            "version": live["version"], "ready_checks": ready.get("checks", {})}


def doctor(expected_exit, key=None):
    report = cli(["doctor", "--json"], expected_exit, parse="json", key=key)
    checks = {check["name"]: check for check in report["checks"]}
    return report, checks


def goal(name, expected, **observed):
    record["goals"].append({"goal": name, "expected": expected, **observed})


def wait_setup(expected):
    for _ in range(30):
        status, body, _ = http("/v1/diagnostics/setup", key=secret)
        if status == 200 and body["overall_status"] == expected:
            return body
        time.sleep(0.3)
    raise AssertionError("setup did not reach " + expected)


def log_identity(row):
    fields = row.get("fields", {})
    return [row.get("ts"), row.get("module"), row.get("action"), row.get("level"), fields.get("trace_id")]


def write_json(path, doc):
    path.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")


with tempfile.TemporaryDirectory(dir=runtime, prefix="support-home-") as home:
    environment = {k: v for k, v in os.environ.items() if not k.startswith(("SUBKIT_", "XDG_"))}
    environment.update(HOME=home, NO_UPDATE_CHECK="1", NO_COLOR="1", SUBKIT_ENGINE_URL=base)
    try:
        assert cli(["--version"], 0).strip() == engine_version
        root_help = cli(["--help"], 0)
        help_docs = {name: cli([*name.split(), "--help"], 0)
                     for name in ("status", "doctor", "logs", "diagnostics", "diagnostics setup", "diagnostics errors")}
        assert all(name in root_help for name in ("doctor", "status", "logs", "diagnostics"))
        assert not re.search(r"(?m)^\s*(support|support-export)\s{2,}", root_help)
        assert "Exit" in help_docs["doctor"] or "exit" in help_docs["doctor"]
        assert "NDJSON" in help_docs["logs"]
        (evidence / "signed-cli-help.txt").write_text(
            "\n".join(f"subkit {name} --help\n{text.strip()}\n" for name, text in help_docs.items()),
            encoding="utf-8",
        )
        record["supported"] = {"status": True, "doctor": True, "logs": True,
                               "diagnostics_setup": True, "diagnostics_errors": True,
                               "standalone_support_export_advertised": False}
        cli(["login", "--engine-url", base, "--api-key", secret], 0)
        saved = Path(home) / ".subkit" / "config.json"
        assert saved.is_file()
        status = cli(["status"], 0)
        assert "engine_ok" in status
        baseline, normal = doctor(0)
        assert baseline["overall"] == "ok"
        assert normal["reachability"]["status"] == normal["authn"]["status"] == normal["setup"]["status"] == "ok"
        health = independent_health()
        identity_before, _, _ = http("/v1/identity/whoami", key=secret)
        assert identity_before == 200
        goal("healthy baseline", "Fresh CLI login reports healthy and authenticated where independent probes agree",
             status="passed", doctor=baseline, http=health, identity_http=identity_before)

        since = dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        denied_http, denied, trace = http("/v1/diagnostics/setup", key=canary)
        assert denied_http == 401 and trace and denied["trace_id"] == trace
        bad, blocked = doctor(2, key=canary)
        assert bad["overall"] == "blocked" and blocked["authn"]["status"] == "blocked"
        assert blocked["reachability"]["status"] == "ok"
        goal("distinguish invalid credential from outage", "Doctor blocks authentication while the engine remains ready",
             status="passed", doctor=bad, independent_http=denied_http, public_health=independent_health(), trace_id=trace)

        setting = "/v1/settings/llm.summarize_provider"
        status, original, _ = http(setting, key=secret)
        assert status == 200 and original["value"] is None
        try:
            changed, _, _ = http(setting, key=secret, method="PUT", body={"value": "openai"})
            assert changed == 200
            broken = wait_setup("blocked")
            direct_health = independent_health()
            doctor_broken, checks = doctor(2)
            assert checks["reachability"]["status"] == "ok" and checks["setup"]["status"] == "blocked"
            setup = cli(["diagnostics", "setup", "--json"], 0, parse="json")
            assert setup["summary_counts"] == broken["summary_counts"]
            assert setup["sections"]["llm"]["issues"] == broken["sections"]["llm"]["issues"]
            assert len(broken["sections"]["llm"]["issues"]) == 1

            repeat, repeat_checks = doctor(2)
            hint = checks["setup"].get("hint", "")
            points_to_self = "doctor --json" in hint
            points_to_setup = "diagnostics setup --json" in hint
            section_detail_missing = all("sections" not in output and "issues" not in output
                                         for output in (doctor_broken, repeat))
            assert repeat_checks["setup"]["status"] == "blocked"
            detail_matches = (points_to_setup or (
                points_to_self
                and repeat.get("sections", {}).get("llm", {}).get("issues") == broken["sections"]["llm"]["issues"]
            ))
            goal("diagnose a benign setup blocker", "Doctor reports the engine as reachable and setup as blocked",
                 status="passed", doctor=doctor_broken, independent_http=direct_health,
                 cli_setup_llm_issues=setup["sections"]["llm"]["issues"])
            goal("follow the suggested detailed diagnosis", "The recommended JSON command shows per-section details",
                 status="passed" if detail_matches else "failed",
                 control_command="diagnostics setup --json", suggested=checks["setup"].get("hint"),
                 repeated_doctor_fields=sorted(repeat), per_section_detail_missing=section_detail_missing)
        finally:
            restored, _, _ = http(setting, key=secret, method="PUT", body={"value": original["value"]})
            assert restored == 200
        fixed = wait_setup("ok")
        afterward, final_checks = doctor(0)
        assert afterward["overall"] == "ok" and final_checks["setup"]["status"] == "ok"
        assert final_checks["authn"]["status"] == "ok"
        status, value, _ = http(setting, key=secret)
        assert status == 200 and value["value"] == original["value"]
        assert fixed["sections"]["llm"]["issues"] == []
        goal("recover and refresh diagnosis", "Correction clears the blocker in a fresh CLI process and direct setup",
             status="passed", restored_value=value["value"], doctor=afterward, independent_http=independent_health())

        log_args = ["logs", "--since", since, "--module", "auth", "--action", "denied",
                    "--level", "warn", "--limit", "50", "--json"]
        logs_stdout = cli(log_args, 0)
        repeat_stdout = cli(log_args, 0)
        assert logs_stdout == repeat_stdout
        try:
            logs = [json.loads(line) for line in logs_stdout.splitlines() if line.strip()]
            is_ndjson = True
        except json.JSONDecodeError:
            is_ndjson = False
            decoder = json.JSONDecoder()
            rest = logs_stdout.lstrip()
            logs = []
            while rest:
                row, end = decoder.raw_decode(rest)
                logs.append(row)
                rest = rest[end:].lstrip()
        assert logs
        goal("stream parseable line-delimited logs", "The advertised NDJSON has one valid JSON object per line",
             status="passed" if is_ndjson else "failed", reproduced_twice=True,
             nonblank_output_lines=sum(bool(line.strip()) for line in logs_stdout.splitlines()),
             decoded_objects=len(logs))
        floor_ms = int(dt.datetime.fromisoformat(since.replace("Z", "+00:00")).timestamp() * 1000)
        query = urlencode({"since": floor_ms, "module": "auth", "action": "denied", "level": "warn", "limit": 50})
        direct_status, direct_logs, _ = http("/v1/diagnostics/logs?" + query, key=secret)
        assert direct_status == 200
        direct_rows = direct_logs if isinstance(direct_logs, list) else direct_logs["entries"]
        cli_hits = [log_identity(row) for row in logs if log_identity(row)[-1] == trace]
        api_hits = [log_identity(row) for row in direct_rows if log_identity(row)[-1] == trace]
        assert cli_hits and cli_hits == api_hits
        assert all(row[1:4] == ["auth", "denied", "warn"] and row[0] >= floor_ms for row in cli_hits)
        errors = cli(["diagnostics", "errors", "--trace-id", trace, "--json"], 0, parse="json")
        goal("correlate an auth denial for support", "Filtered CLI logs and direct ring read contain the same trace",
             status="passed", since=since, trace=trace, allowlisted_log_rows=cli_hits,
             errors_snapshot_rows=len(errors["items"]))
        bundle = {"format": "QA-assembled local support handoff", "release": record["release"],
                  "health": health, "before": baseline, "misconfiguration": doctor_broken,
                  "after": afterward, "incident": {"trace_id": trace, "status": denied_http, "log_rows": cli_hits}}
        bundle_path = evidence / "support-handoff.json"
        write_json(bundle_path, bundle)
        serialized = bundle_path.read_text()
        assert secret not in serialized and canary not in serialized
        assert trace in serialized and stat.S_IMODE(bundle_path.stat().st_mode) & 0o077 == 0
        goal("prepare an offline support handoff", "Local JSON keeps correlation metadata and omits synthetic credentials",
             status="passed", path=bundle_path.name, builtin_export=False, raw_cli_full_canary_presence=raw_presence)
    finally:
        write_json(evidence / "support-cases.json", record)

sys.exit(1 if any(goal["status"] == "failed" for goal in record["goals"]) else 0)
