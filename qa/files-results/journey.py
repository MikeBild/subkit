"""Signed Engine journeys for attachment correction and concurrent file history."""
import base64
import concurrent.futures
import hashlib
import json
import os
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from importlib import import_module
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener

BASE = os.environ["QA_BASE"]
assert urlsplit(BASE).hostname == "127.0.0.1"
OUTPUT = Path(sys.argv[1])
MODE = sys.argv[2]
INTAKE = "/v1/intake/items"
DOC = "apps/engine/src/http/reference/"
EXPECTED = {
    "intake": {
        "contract": DOC + "reference-files-results-signals.en.md:39-60",
        "effect": "Invalid JSON labelled application/json is refused with 422 content_type_mismatch.",
        "recovery": "No item or file is stored on refusal. Correcting the request stores one item and the exact valid JSON.",
    },
    "concurrent": {
        "contract": DOC + "maintain-sources-skills-and-files.en.md:54-77",
        "effect": "Both successful replacements of a shared file keep the same reference and all three states remain readable.",
    },
}
extra = import_module("workflow-data")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from workspace_egress import allow_workspace_egress
EXPECTED.update(extra.EXPECTED)
receipts = []


def now():
    return datetime.now(timezone.utc)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def http(route, key=None, body=None):
    trace = uuid.uuid4().hex
    method = "GET" if body is None else "POST"
    headers = {"traceparent": f"00-{trace}-{uuid.uuid4().hex[:16]}-01"}
    if key:
        headers["Authorization"] = "Bearer " + key
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = Request(BASE + route, data=None if body is None else json.dumps(body).encode(),
                      headers=headers, method=method)
    try:
        response = build_opener(ProxyHandler({})).open(request, timeout=20)
    except HTTPError as error:
        response = error
    with response:
        raw = response.read()
        receipts.append(dict(time=now().isoformat(), method=method, route=urlsplit(route).path, status=response.status,
                             trace_id=response.headers.get("x-trace-id") or trace))
        return response.status, raw


def obj(route, key=None, body=None, expected=None):
    status, raw = http(route, key, body)
    try:
        row = json.loads(raw)
    except (ValueError, UnicodeError):
        row = {"non_json_sha256": digest(raw)}
    if expected is not None and status != expected:
        raise RuntimeError(f"Fixture/readback {route} returned {status}, expected {expected}")
    return status, row


def identity(admin, label, role="member"):
    _, user = obj("/v1/identity/users", admin,
                  dict(email=label+"@example.test", display_name=label, role=role, invite={}), 201)
    obj("/v1/identity/invites/redeem", body={"token": user["invite"]["plaintext_token"]}, expected=200)
    _, key = obj("/v1/identity/api-keys", admin,
                 dict(owner_kind="user", owner_id=user["id"], name=label,
                      expires_at=datetime.fromtimestamp(time.time()+1800, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")), 201)
    return key["plaintext_key"]


def upload(filename, data, media="text/plain"):
    return dict(filename=filename, content_type=media, content_base64=base64.b64encode(data).decode())


def intake(author, reader, output):
    filename = "Prüfliste – réseau 日本語.json"
    invalid = b'{"units":}'
    valid = '{"units":3,"site":"Zürich"}'.encode()

    def inventory():
        return {route: sorted(x["id"] for x in obj(route, reader, expected=200)[1]["items"])
                for route in (INTAKE, "/v1/files")}

    body = dict(client_request_id=str(uuid.uuid4()), captured_at=now().strftime("%Y-%m-%dT%H:%M:%SZ"))
    before = inventory()
    status, rejection = obj(INTAKE+"/file", author, body | upload(filename, invalid, "application/json"))
    after_rejection = inventory()
    corrected, item = obj(INTAKE+"/file", author, body | upload(filename, valid, "application/json"))
    after_correction = inventory()
    output.update(before=before, rejection={"http": status, "body": rejection}, after_rejection=after_rejection,
                  correction={"http": corrected, "body": item}, after_correction=after_correction,
                  expected_sha256=digest(valid))
    exact = False
    if corrected == 201 and item.get("id") and item.get("attachment", {}).get("file_id"):
        _, reopened = obj(INTAKE+"/"+item["id"], reader, expected=200)
        file_id = reopened["attachment"]["file_id"]
        added_files = set(after_correction["/v1/files"])-set(before["/v1/files"])
        documented_status, documented_body = http("/v1/files/"+file_id+"/content", reader)
        output.update(reopened=reopened, documented_download={
            "http": documented_status,
            "error": json.loads(documented_body) if documented_status != 200 else None,
            "sha256": digest(documented_body),
        })
        if len(added_files) == 1:
            stored_id, = added_files
            download, raw = http("/v1/files/"+stored_id+"/content", reader)
            output["inventory_download"] = {"http": download, "file_id": stored_id, "sha256": digest(raw)}
            exact = (download == 200 and raw == valid and reopened["title"] == filename
                     and reopened["attachment"]["filename"] == filename
                     and stored_id.removeprefix("fid_") == file_id.removeprefix("fid_")
                     and set(after_correction[INTAKE])-set(before[INTAKE]) == {item["id"]})
    return (status == 422 and "content_type_mismatch" in {rejection.get("code"),
            (rejection.get("error") or {}).get("code") if isinstance(rejection.get("error"), dict) else None}
            and before == after_rejection and exact)


def concurrent_replacements(author, reader, output):
    seed = uuid.uuid4().hex
    files = [(name, (seed+" "+name).encode())
             for name in ("Vorlage – 東京.txt", "Änderung A – 東京.txt", "Änderung B – 서울.txt")]
    first, row = obj("/v1/files/inline", author, upload(*files[0]))
    if first not in (200, 201) or not row.get("id"):
        raise RuntimeError(f"File creation fixture returned {first}")
    path = "/v1/files/" + row["id"]

    def snapshot():
        _, history = obj(path+"/versions", reader, expected=200)
        code, raw = http(path+"/content", reader)
        return {"history": history["items"], "content_http": code, "sha256": digest(raw)}

    before = snapshot()
    if before["content_http"] != 200 or before["sha256"] != digest(files[0][1]) or len(before["history"]) != 1:
        raise RuntimeError("Original file was not independently readable before edits")
    gate = threading.Barrier(2, timeout=10)

    def replace(entry, identity_key):
        gate.wait()
        status, result = obj(path+"/replace", identity_key, upload(*entry))
        return {"http": status, "response": result}

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        a = pool.submit(replace, files[1], author)
        b = pool.submit(replace, files[2], reader)
        writes = [a.result(), b.result()]
    after = snapshot()
    output.update(file_id=row["id"], before=before, replacements=writes, after=after,
                  expected_filenames=[name for name, _ in files])
    accepted = [entry for entry, write in zip(files[1:], writes) if write["http"] == 200]
    if len(accepted) != 2:
        # The documented contract does not specify arbitration of expressly refused concurrent writes.
        raise RuntimeError("Both concurrent replacements were not accepted")
    history = after["history"]
    current = [r for r in history if r["current"]]
    expected_by_name = {name: digest(raw) for name, raw in files}
    if len(history) != 3 or len(current) != 1 or set(r["filename"] for r in history) != set(expected_by_name):
        return False
    if after["content_http"] != 200 or after["sha256"] != expected_by_name[current[0]["filename"]]:
        return False
    recoveries = []
    output["recoveries"] = recoveries
    for version in (r for r in history if not r["current"]):
        status, restored = obj(path+f"/versions/{version['version']}/restore", author, {})
        readback = snapshot()
        recoveries.append({"http": status, "response": restored, "readback": readback})
        if status != 200 or readback["content_http"] != 200 or readback["sha256"] != expected_by_name[version["filename"]]:
            return False
    return True


def correlate(started, finished):
    events = []
    execution_events = []
    execution_ids = {r["execution_id"] for r in receipts if "execution_id" in r}
    for line in Path("engine.private.log").read_text().splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not row.get("ts") or not started <= datetime.fromisoformat(row["ts"]) <= finished:
            continue
        if row.get("module") == "http" and row.get("action") == "request.completed":
            events.append(row)
        execution_id = row.get("execution_id")
        if execution_id in execution_ids:
            execution_events.append({field: row.get(field) for field in ("ts", "module", "action", "trace_id", "execution_id")})
    evidence = []
    missing = []
    for request in receipts:
        matches = [event for event in events if
                   (event.get("trace_id"), event.get("method"), event.get("path"), event.get("status"))
                   == (request["trace_id"], request["method"], request["route"], request["status"])]
        if len(matches) != 1:
            missing.append(request)
            continue
        event, = matches
        evidence.append({"timestamp": event["ts"], **{field: event.get(field)
                         for field in ("trace_id", "method", "path", "status")},
                         "execution_id": request.get("execution_id")})
    if execution_ids:
        (OUTPUT/"engine-executions.jsonl").write_text("".join(json.dumps(row)+"\n" for row in execution_events))
        missing.extend({"execution_id": item} for item in execution_ids-{row["execution_id"] for row in execution_events})
    (OUTPUT/"engine-requests.jsonl").write_text("".join(json.dumps(row)+"\n" for row in evidence))
    return missing


started = now()
result = dict(mode=MODE, expected=EXPECTED[MODE], started=started.isoformat(), status="inconclusive",
              http_receipts=receipts, observed={})
try:
    _, boot = obj("/v1/bootstrap/complete", body=dict(token=Path("bootstrap-token").read_text(),
                  admin_email="qa-editor@example.test", tenant_name="Synthetic QA files",
                  llm_provider="mock", llm_api_key="mock"), expected=200)
    admin = boot["api_key"]
    allow_workspace_egress(BASE, admin)
    author = identity(admin, "editor")
    reader = identity(admin, "reviewer", "admin" if MODE in extra.EXPRESSIONS else "member")
    if MODE in extra.EXPRESSIONS:
        passed = extra.workflow(MODE, admin, reader, result["observed"], obj, receipts, now)
    elif MODE == "composer":
        passed = extra.composer(admin, author, reader, result["observed"], obj, upload, http, digest, now)
    else:
        execute = {"intake": intake, "concurrent": concurrent_replacements}[MODE]
        passed = execute(author, reader, result["observed"])
    result["status"] = "passed" if passed else "failed"
except (KeyError, ValueError, OSError, RuntimeError) as error:
    result["blocker"] = str(error)
time.sleep(0.15)
finished = now()
result["finished"] = finished.isoformat()
result["unmatched_engine_requests"] = correlate(started, finished)
if result["unmatched_engine_requests"]:
    result["status"] = "inconclusive"
(OUTPUT/"result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2)+"\n")
sys.exit({"passed": 0, "failed": 1, "inconclusive": 2}[result["status"]])
