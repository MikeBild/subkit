#!/usr/bin/env python3
"""Observe a real engine inbox delivery using only public SubKit surfaces."""
from datetime import datetime
import json
import os
import re
import resource
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(os.environ["QA_RUNTIME"])
EVIDENCE = ROOT / "evidence"
BASE = os.environ["QA_BASE"]
CLI = os.environ["SUBKIT_CLI"]
PAUSE = "/v1/identity/me/notification-pause"
INBOX = "/v1/notifications/inbox"
ADMIN = os.environ["SUBKIT_API_KEY"]
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
report = {"schema_version": 1, "release": os.environ["QA_RELEASE_TAG"], "persona": "workspace member",
          "steps": [], "legacy_probes": []}
stage = "member credential"
started = time.monotonic()


def http(path, method="GET", body=None, *, key, expected=200):
    request = urllib.request.Request(
        BASE + path, method=method,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"} if key
        else {"Content-Type": "application/json"},
        data=json.dumps(body).encode() if body is not None else None,
    )
    try:
        response = opener.open(request, timeout=20)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        raw = response.read()
        data = json.loads(raw) if raw else {}
        status = response.code
    if status != expected:
        code = data.get("code", "") if isinstance(data, dict) else ""
        raise AssertionError(f"{method} {path} returned {status}, expected {expected}"
                             + (f" ({code})" if re.fullmatch(r"[a-z_]{1,60}", code) else ""))
    return data


def record(step, **facts):
    report["steps"].append({"step": step, **facts})


def invoke_cli(home, key, *args):
    env = dict(os.environ, HOME=str(home), XDG_CONFIG_HOME=str(home / ".config"),
               SUBKIT_API_KEY=key, SUBKIT_ENGINE_URL=BASE, NO_COLOR="1", NO_UPDATE_CHECK="1")
    result = subprocess.run([CLI, "notifications", "inbox", *args, "--json"], env=env,
                            capture_output=True, text=True, timeout=25)
    if result.returncode:
        raise AssertionError(f"inbox {args[0]} exited {result.returncode}")
    return result.stdout


def cli(home, key, *args):
    # The inbox command itself is the default listing surface.
    effective = args[1:] if args[0] == "list" else args
    raw = invoke_cli(home, key, *effective)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        record("cli_json_diagnostic", command=args[0], **output_shape(raw))
        raise


def decode_stream(raw):
    decoder = json.JSONDecoder()
    values = []
    rest = raw.strip()
    while rest:
        try:
            value, index = decoder.raw_decode(rest)
        except json.JSONDecodeError:
            break
        values.append(value)
        rest = rest[index:].lstrip()
    return values, rest


def output_shape(raw):
    values, rest = decode_stream(raw)
    shape = [{"array_ids": ids(value)} if isinstance(value, list)
             else {"acked": value["acked"]} if isinstance(value, dict) and "acked" in value
             else {"type": type(value).__name__}
             for value in values]
    return {"json_values": shape, "remaining_non_json": bool(rest),
            "contains_table_heading": "event_type" in rest and "created_at" in rest}


def probe_nested_list(member, item_id):
    paths = (("list", "--all"), ("list",))
    findings = []
    for attempt, args in enumerate(paths, 1):
        home = ROOT / f"nested-list-{attempt}"
        home.mkdir()
        raw = invoke_cli(home, member, *args)
        try:
            rows = json.loads(raw)
            single_usable_document = ids(rows) == [item_id]
        except (json.JSONDecodeError, AssertionError):
            single_usable_document = False
        findings.append({"args": [*args, "--json"], "single_usable_document": single_usable_document,
                         **output_shape(raw)})
    report["nested_cli_list_probe"] = findings


LEGACY_FIXTURES = (
    "798d6496fc1f1b348fdd2128eb5c58773ce445f5",
    "53b68cd654a5f539187c7841ece6c9da2b9ee2e7",
)


def legacy_fixture(commit):
    fixture_path = "qa/cli/notifications-lifecycle.py"
    present = subprocess.run(["git", "cat-file", "-e", f"{commit}^{{commit}}"],
                             capture_output=True).returncode == 0
    resolution = {"commit": commit, "path": fixture_path, "present_before": present}
    report.setdefault("legacy_fixture_resolution", []).append(resolution)
    if not present:
        try:
            fetched = subprocess.run(
                ["git", "fetch", "--no-tags", "--depth=1", "origin", commit],
                capture_output=True, timeout=60,
            )
        except subprocess.TimeoutExpired:
            raise AssertionError(f"Infrastructure: timed out fetching pinned fixture commit {commit}") from None
        resolution["fetch_exit_code"] = fetched.returncode
        if fetched.returncode:
            raise AssertionError(f"Infrastructure: fetch of pinned fixture commit {commit} exited {fetched.returncode}")
    verified = subprocess.run(["git", "rev-parse", "--verify", f"{commit}^{{commit}}"],
                              capture_output=True, text=True)
    if verified.returncode or verified.stdout.strip() != commit:
        raise AssertionError(f"Infrastructure: pinned fixture commit {commit} could not be verified")
    extracted = subprocess.run(["git", "show", f"{commit}:{fixture_path}"], capture_output=True)
    if extracted.returncode:
        raise AssertionError(f"Infrastructure: pinned fixture {commit}:{fixture_path} could not be read")
    resolution["verified"] = True
    return extracted.stdout


def legacy_probe(commit, member):
    source = legacy_fixture(commit)
    ref = commit[:7]
    sandbox = ROOT / f"legacy-{ref}"
    (sandbox / "home").mkdir(parents=True)
    path = sandbox / "original.py"
    path.write_bytes(source)
    run = subprocess.run(["python3", str(path)], env=dict(os.environ, QA_RUNTIME=str(sandbox),
                         SUBKIT_API_KEY=member), capture_output=True, text=True, timeout=45)
    result = sandbox / "evidence/notifications-lifecycle.json"
    facts = {"commit": ref, "exit_code": run.returncode,
             "http_error": next(iter(re.findall(r"HTTP Error (\d+)", run.stderr)), None),
             "assertions": json.loads(result.read_text())["events"] if result.exists() else []}
    spec = sandbox / "evidence/spec-results.json"
    if spec.exists():
        facts["recorded_steps"] = [step["id"] for case in json.loads(spec.read_text())["cases"]
                                   for step in case["steps"]]
    report["legacy_probes"].append(facts)


def deliver(workflow, marker, key):
    execution = http("/v1/executions", "POST", {
        "source": "saved", "workflow_id": workflow, "input": {}, "idempotency_key": marker,
    }, key=key)
    assert execution["status"] == "failed", "synthetic transform must fail deliberately"
    execution_id = execution["execution_id"]
    terminal = http(f"/v1/executions/{execution_id}", key=key)
    assert terminal["status"] == "failed" and terminal["workflow_id"] == workflow
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        page = http(INBOX, key=key)
        matches = [row for row in page["items"] if row["resource_id"] == execution_id]
        if matches:
            assert len(matches) == 1
            item = matches[0]
            assert (item["event_type"], item["resource_type"], item["actionable"], item["read"]) == (
                "execution.failed", "execution", True, False)
            record("engine_delivery", phase=marker, execution_id=execution_id,
                   inbox_id=item["id"], event=item["event_type"], execution_status=terminal["status"])
            return item["id"]
        time.sleep(0.3)
    raise AssertionError("No actionable inbox delivery for the synthetic failed execution")


def ids(rows):
    assert isinstance(rows, list)
    return [row["id"] for row in rows]


member = None
paused_by_test = False
try:
    user = http("/v1/identity/users", "POST", {
        "email": "notification-member@subkit-qa.example", "display_name": "QA Notification Member",
        "role": "member", "invite": {},
    }, key=ADMIN, expected=201)
    redeemed = http("/v1/identity/invites/redeem", "POST",
                    {"token": user["invite"]["plaintext_token"]}, key=None)
    assert redeemed["user_id"] == user["id"] and user["role"] == "member"
    member = http("/v1/identity/api-keys", "POST", {
        "owner_kind": "user", "owner_id": user["id"], "name": "Disposable notifications CLI",
    }, key=ADMIN, expected=201)["plaintext_key"]
    identity = http("/v1/identity/whoami", key=member)
    assert (identity["id"], identity["kind"], identity["role_name"]) == (user["id"], "user", "member")
    record("member_identity", role=user["role"], user_id=user["id"], key_owner_verified=True)
    stage = "legacy harness"
    for commit in LEGACY_FIXTURES:
        legacy_probe(commit, member)

    stage = "baseline"
    before = http(PAUSE, key=member)
    assert before["paused"] is False
    baseline = http(INBOX, key=member)
    assert not baseline["items"]
    workflow = http("/v1/workflows", "POST", {
        "name": "QA synthetic notification", "slug": "qa-synthetic-notification",
        "steps": [{"kind": "transform", "id": "fixture", "language": "javascript",
                   "expression": "throw new Error('Synthetic notification fixture');"}],
    }, key=member, expected=201)
    first = deliver(workflow["id"], "before-pause", member)
    probe_nested_list(member, first)
    home = ROOT / "home"
    assert ids(cli(home, member, "list")) == [first]
    assert ids(cli(home, member, "list")) == []
    assert ids(cli(home, member, "list", "--all", "--unread")) == [first]
    record("baseline_and_cursor", paused=False, initial_ids=[], seen_first=[first],
           next_invocation=[], unread_ids=[first])

    stage = "pause and retain"
    response = http(PAUSE, "PUT", {"mode": "for", "minutes": 10}, key=member)
    paused_by_test = response["paused"] is True
    actual = http(PAUSE, key=member)
    assert paused_by_test and actual == response and actual["mode"] == "until"
    duration = datetime.fromisoformat(actual["until"]) - datetime.fromisoformat(actual["paused_at"])
    assert duration.total_seconds() == 600
    paused_ids = ids(cli(home, member, "list", "--all"))
    assert paused_ids == [first]
    record("pause_readback", paused=True, mode=actual["mode"], duration_seconds=int(duration.total_seconds()),
           existing_cli_ids=paused_ids)
    second = deliver(workflow["id"], "during-pause", member)
    assert ids(cli(home, member, "list")) == [second]
    paused_items = http(INBOX, key=member)["items"]
    assert ids(paused_items) == [first, second] and not any(row["read"] for row in paused_items)
    record("shared_inbox_during_pause", ids=ids(paused_items), unread=2, new_cli_ids=[second])

    stage = "resume"
    resumed = http(PAUSE, "DELETE", key=member)
    after = http(PAUSE, key=member)
    assert resumed["paused"] is False and after["paused"] is False
    paused_by_test = False
    assert ids(cli(home, member, "list", "--all")) == [first, second]
    record("resume_readback", paused=False, retained_ids=[first, second])
    third = deliver(workflow["id"], "after-resume", member)
    assert ids(cli(home, member, "list")) == [third]

    stage = "read and unread state"
    ack_output = invoke_cli(home, member, "ack")
    ack_values, remainder = decode_stream(ack_output)
    counts = [value["acked"] for value in ack_values if isinstance(value, dict) and "acked" in value]
    assert not remainder and counts == [3]
    report["nested_cli_ack_probe"] = {
        "args": ["ack", "--json"], "single_usable_document": ack_values == [{"acked": 3}],
        **output_shape(ack_output),
    }
    assert not ids(cli(home, member, "list", "--all", "--unread"))
    read = http(INBOX, key=member)
    assert ids(read["items"]) == [first, second, third] and all(row["read"] for row in read["items"])
    assert read["unread_count"] == 0
    record("ack_persists", acked=counts[0], read_ids=ids(read["items"]), unread_count=0)
    assert http(INBOX + "/unread", "POST", {"ids": [second]}, key=member)["unmarked"] == 1
    fresh_home = ROOT / "fresh-home"
    fresh_home.mkdir()
    unread = ids(cli(fresh_home, member, "list", "--all", "--unread"))
    assert unread == [second]
    after_unread = http(INBOX + "?unread_only=true", key=member)
    assert ids(after_unread["items"]) == [second] and after_unread["unread_count"] == 1
    record("unread_persists", http_ids=ids(after_unread["items"]), fresh_cli_ids=unread,
           unread_count=after_unread["unread_count"])
    report["lifecycle_status"] = "passed"
    cases = [*report["nested_cli_list_probe"], report["nested_cli_ack_probe"]]
    report["nested_json_contract"] = "passed" if all(case["single_usable_document"] for case in cases) else "failed"
    report["status"] = report["nested_json_contract"]
except Exception as error:
    report["status"] = "failed"
    report["lifecycle_status"] = "failed"
    report["diagnostic"] = {"stage": stage, "type": type(error).__name__}
    if isinstance(error, AssertionError):
        report["diagnostic"]["assertion"] = str(error)
finally:
    if paused_by_test:
        try:
            http(PAUSE, "DELETE", key=member)
        except Exception:
            report["cleanup_pause"] = "failed; disposable stack removed by runner"
    own = resource.getrusage(resource.RUSAGE_SELF)
    children = resource.getrusage(resource.RUSAGE_CHILDREN)
    usage = {"wall_seconds": round(time.monotonic() - started, 3),
             "harness_peak_rss_kib": own.ru_maxrss, "largest_child_peak_rss_kib": children.ru_maxrss,
             "user_cpu_seconds": round(own.ru_utime + children.ru_utime, 3),
             "system_cpu_seconds": round(own.ru_stime + children.ru_stime, 3)}
    (EVIDENCE / "harness-usage.json").write_text(json.dumps(usage) + "\n")
    (EVIDENCE / "result.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({field: report.get(field) for field in
                      ("status", "lifecycle_status", "nested_json_contract", "diagnostic")}))
raise SystemExit(report["status"] != "passed")
