"""Verdicts, scripted model and readbacks of the app-ask journeys (QA-14480).

desktop-allow-app-from-ask-then-step-runs and desktop-decline-app-ask-nothing-done: the person asks the
Cockpit chat to read a window of an app SubKit Desktop does not allow yet, and answers the Desktop's ask
with **Allow** or **Don’t allow**.

Given (harness): the signed Desktop has the macOS Accessibility and Screen Recording permissions the guide
names for Apps (granted for the bundle id before the app starts, taken back afterwards), personal use is
on, and a signed third-party app (Google Chrome on the hosted image, team id read with codesign) has one
window of its own.

Channels independent of the Desktop window:
- the Engine's tool results the scripted model receives (`computer_apps`, `computer_snapshot`);
- `local-allowances.json` of the disposable profile (bundle id and team id of the allowed app);
- GET /v1/devices with the sign-in fixture's QA_SIGNIN_READBACK_KEY (`allowance_counts.app`).
The ask itself is read through Accessibility (its texts), then answered with the named button.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import threading
import time
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import UUID

import personal_browser
import vault_model as vm

TARGET_APP = Path(os.environ.get("QA_APP_ASK_TARGET") or "/Applications/Google Chrome.app")
ASK_TITLE = "Allow SubKit to use “{app}”?"  # apps/desktop/src/shared/i18n.ts askApp.title (en)
BUTTONS = {"allow": "Allow", "decline": "Don’t allow"}  # askApp.allow / askApp.deny (en)
# The person the OIDC fixture signs in as (qa/desktop/oidc-server-fixture/run.sh EMAIL).
FIXTURE_EMAIL = "desktop-fixture@example.test"
TCC_DB = "/Library/Application Support/com.apple.TCC/TCC.db"
TCC_SERVICES = ("kTCCServiceAccessibility", "kTCCServiceScreenCapture")
ASK_SECONDS = 90
TURN_SECONDS = 150
DEVICE_SECONDS = 30
ACTING = ("computer_press", "computer_focus", "computer_select", "computer_set_value", "computer_type",
          "computer_key", "computer_scroll")

ASK_NAMES = "the ask names the app"
STEP_RUNS = "after Allow the retried step reads the window (Engine tool result done)"
IDENTITY = ("the app keeps its signed identity in the allowances (local-allowances.json bundle id and team id; "
            "GET /v1/devices allowance_counts.app one more)")
DECLINE_ASKED = "the ask appeared and was answered with Don’t allow"
NOT_ADDED = ("the app is not added (local-allowances.json has no entry; GET /v1/devices allowance_counts.app "
             "unchanged)")
NOTHING_SENT = "nothing is sent to the app (every step on its window refused with nothing changed, none done)"
NAMES = {"allow": (ASK_NAMES, STEP_RUNS, IDENTITY), "decline": (DECLINE_ASKED, NOT_ADDED, NOTHING_SENT)}


def ok(name, passed, observed):
    return {"name": name, "passed": bool(passed), "observed": observed}


def gap(name, observed):
    return {"name": name, "passed": None, "status": "harness_gap", "observed": observed}


def prompt(mode: str, display: str) -> str:
    if mode == "allow":
        return f"Read the window of {display} on my Mac and tell me what it shows."
    return f"Use {display} on my Mac: look at its window and tell me what it shows."


def ask_steps(mode: str, display: str) -> list[dict]:
    """Driver steps while the chat runs: wait for the Desktop's ask, keep its texts, answer it."""
    title = ASK_TITLE.format(app=display)
    return [{"op": "attach", "timeout": 20, "label": "signed app"},
            {"op": "wait_text", "any": [title], "timeout": ASK_SECONDS, "contains": True, "label": "app ask"},
            {"op": "texts", "as": "ask_texts"},
            {"op": "screenshot", "name": f"app-ask-{mode}.png", "screen": True, "optional": True},
            {"op": "press", "any": [BUTTONS[mode]], "timeout": 10, "contains": False, "index": 0, "click": False,
             "roles": ["AXButton"]},
            {"op": "sleep", "seconds": 2},
            {"op": "probe_text", "any": [title], "as": "ask_still_open"}]


# ------------------------------------------------------------------ scripted model

def tool_names(body: dict) -> set[str]:
    return {(tool.get("function") or {}).get("name") for tool in body.get("tools") or [] if isinstance(tool, dict)}


def _text(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(str(part.get("text", "")) for part in content if isinstance(part, dict))
    return ""


def turn_calls(body: dict, wanted: str) -> list[dict] | None:
    """(tool, args, result) rounds after the person's message with `wanted`; None when it is another chat."""
    messages = [m for m in body.get("messages") or [] if isinstance(m, dict)]
    start = next((i for i in range(len(messages) - 1, -1, -1)
                  if messages[i].get("role") == "user" and wanted in _text(messages[i].get("content"))), None)
    if start is None:
        return None
    calls, results = [], {}
    for message in messages[start + 1:]:
        if message.get("role") == "tool":
            results[message.get("tool_call_id")] = _text(message.get("content"))
        for call in message.get("tool_calls") or []:
            function = call.get("function") or {}
            try:
                args = json.loads(function.get("arguments") or "{}")
            except ValueError:
                args = {}
            calls.append({"id": call.get("id"), "name": function.get("name"), "args": args})
    return [{**call, "result": results.get(call["id"])} for call in calls]


def _objects(text: str):
    """Every JSON object in a tool result, also inside the untrusted frames that hold JSON as text."""
    try:
        root = json.loads(text)
    except (TypeError, ValueError):
        root = None
    stack = [root] if root is not None else []
    seen_text = [text] if root is None else []
    while stack:
        value = stack.pop()
        if isinstance(value, dict):
            yield value
            stack.extend(value.values())
        elif isinstance(value, list):
            stack.extend(value)
        elif isinstance(value, str) and "{" in value:
            seen_text.append(value)
    for chunk in seen_text:
        for match in re.finditer(r"\{[^{}]*\}", chunk):
            try:
                found = json.loads(match.group(0))
            except ValueError:
                continue
            if isinstance(found, dict):
                yield found


def result_view(text: str | None) -> dict:
    """What the Engine told the model about one step: done, refused and why, and whether it read a window.

    The model receives a refusal's error_code and message under `data` (journeys.yml run 50792458198,
    app-ask-model-requests.jsonl); the top level is the fallback (acceptance of c26386fbb, finding 1)."""
    if text is None:
        return {"ok": None}
    try:
        data = json.loads(text)
    except ValueError:
        data = None
    if not isinstance(data, dict):
        return {"ok": None, "unparsed": True}
    inner = data.get("data") if isinstance(data.get("data"), dict) else {}
    error_code = inner.get("error_code") or data.get("error_code")
    message = inner.get("message") or data.get("message")
    return {"ok": data.get("ok") if isinstance(data.get("ok"), bool) else None,
            "error_code": error_code if isinstance(error_code, str) else None, "status": inner.get("status"),
            "message": str(message or "")[:300] or None,
            "nothing_changed": "nothing_changed" in inner,
            "read": bool(inner.get("snapshot_id") or inner.get("tree"))}


def windows_in(text: str | None) -> list[dict]:
    return [obj for obj in _objects(text or "") if "window_id" in obj and "bundle_id" in obj]


def decide(body: dict, wanted: str, mode: str, bundle_id: str, device_id: str | None = None) -> dict | None:
    """The scripted model: list windows, read the target's window, retry once after an ask (Allow only).

    With `device_id` every step names this journey's device, so a device an earlier journey enrolled for the same
    fixture person (with the app already allowed) never answers it (journeys.yml run 50774024665)."""
    calls = turn_calls(body, wanted)
    if calls is None:
        return None
    on_device = {"device_id": device_id} if device_id else {}
    if not calls:
        return {"name": "computer_apps", "args": on_device} if "computer_apps" in tool_names(body) \
            else {"stop": "computer_apps_not_offered"}
    last = calls[-1]
    if last["name"] == "computer_apps":
        target = next((w for w in windows_in(last["result"])
                       if w.get("bundle_id") == bundle_id and w.get("needs_allowance") is True), None)
        if target is None:
            return {"stop": "target_not_listed"}
        return {"name": "computer_snapshot", "args": {"window_id": target["window_id"], **on_device}}
    if last["name"] == "computer_snapshot":
        view = result_view(last["result"])
        reads = [c for c in calls if c["name"] == "computer_snapshot"]
        asked = "asked the person" in (view.get("message") or "")
        if mode == "allow" and view.get("ok") is False and view.get("error_code") == "outside_allowance" \
                and asked and len(reads) < 2:
            return {"name": "computer_snapshot", "args": dict(last["args"])}
    return None


def serve(record: Path, decide_fn) -> ThreadingHTTPServer:
    """OpenAI-compatible chat completions endpoint that plays `decide_fn` and records every request."""
    lock = threading.Lock()
    record.parent.mkdir(parents=True, exist_ok=True)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, status, payload):
            data = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path.split("?")[0] == "/v1/models":
                return self.reply(200, {"object": "list", "data": [{"id": "qa-scripted", "object": "model"}]})
            self.reply(404, {"error": {"message": "not found"}})

        def do_POST(self):
            if self.path.split("?")[0] != "/v1/chat/completions":
                return self.reply(404, {"error": {"message": "not found"}})
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            except ValueError:
                return self.reply(400, {"error": {"message": "invalid JSON"}})
            action = decide_fn(body)
            with lock, record.open("a") as stream:
                stream.write(json.dumps({"at": time.time(), "action": (action or {}).get("name"),
                                         "stop": (action or {}).get("stop"), "body": body}) + "\n")
            answer = vm.completion(body, action)
            if not body.get("stream"):
                return self.reply(200, answer)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for chunk in vm.stream_chunks(answer):
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            self.wfile.write(b"data: [DONE]\n\n")

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def read_records(path: Path) -> list[dict]:
    try:
        lines = path.read_text().splitlines()
    except OSError:
        return []
    rows = []
    for line in lines:
        try:
            rows.append(json.loads(line))
        except ValueError:
            continue
    return rows


EVIDENCE_RESULT_CHARS = 4000


def write_model_evidence(records: list[dict], wanted: str, path: Path) -> None:
    """Keeps every model request of this chat in the evidence (acceptance of dee5b0ed4, finding 2): the tools it
    offered, what the scripted model did, and each tool round with its result, capped; no message texts."""
    rows = []
    for row in records:
        calls = turn_calls(row.get("body") or {}, wanted)
        if calls is None:
            continue
        kept = []
        for call in calls:
            result = call["result"]
            long = isinstance(result, str) and len(result) > EVIDENCE_RESULT_CHARS
            kept.append({"tool": call["name"], "args": call["args"],
                         "result": result[:EVIDENCE_RESULT_CHARS] if long else result, "truncated": long})
        rows.append({"at": row.get("at"), "action": row.get("action"), "stop": row.get("stop"),
                     "tools": sorted(name for name in tool_names(row.get("body") or {}) if name), "calls": kept})
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows))


def tool_turn(mine: list[dict], wanted: str) -> dict | None:
    """The request that carries the chat's tool turn: the one offering the app tools with the most tool rounds, the
    latest of equals. The Engine also sends requests with the person's message that offer no tools and carry no
    rounds; they neither change the steps nor end the turn (acceptance of dee5b0ed4, finding 1)."""
    offering = [r for r in mine if "computer_apps" in tool_names(r.get("body") or {})] or mine
    best = None
    for row in offering:
        if best is None or len(turn_calls(row["body"], wanted) or []) >= len(turn_calls(best["body"], wanted) or []):
            best = row
    return best


def summarize(records: list[dict], wanted: str, bundle_id: str) -> dict:
    """Evidence-safe view of the chat turn: the tools offered and every step with its result, no window tree."""
    mine = [r for r in records if turn_calls(r.get("body") or {}, wanted) is not None]
    last = tool_turn(mine, wanted)
    calls = turn_calls(last["body"], wanted) if last else []
    steps, target_windows = [], set()
    for call in calls:
        view = result_view(call["result"])
        step = {"tool": call["name"], "window_id": call["args"].get("window_id"), **view}
        if call["name"] == "computer_apps":
            listed = [w for w in windows_in(call["result"]) if w.get("bundle_id") == bundle_id]
            target_windows |= {w.get("window_id") for w in listed}
            step["target_windows"] = [{k: w.get(k) for k in ("window_id", "needs_allowance", "view_only")}
                                      for w in listed]
        steps.append(step)
    listed = any(w.get("needs_allowance") is True for s in steps for w in s.get("target_windows", []))
    return {"requests": len(mine), "computer_offered": any("computer_apps" in tool_names(r["body"]) for r in mine),
            "target_listed_needs_allowance": listed, "target_windows": sorted(str(w) for w in target_windows),
            "steps": steps, "stops": [r.get("stop") for r in mine if r.get("stop")],
            "finished": bool(last) and last.get("action") is None}


# ------------------------------------------------------------------ verdicts

def _precondition(obs: dict) -> object | None:
    if obs.get("error"):
        return obs["error"]
    model = obs.get("model") or {}
    if not model.get("computer_offered"):
        return {"reason": "the chat offered no app tools (computer_apps) to the model",
                "permissions": obs.get("permissions"), "stops": model.get("stops")}
    if not model.get("target_listed_needs_allowance"):
        return {"reason": "the target app's window was not listed as an app to allow", "steps": model.get("steps")}
    return None


def _target_steps(obs: dict) -> list[dict]:
    model = obs.get("model") or {}
    windows = set(model.get("target_windows") or [])
    return [s for s in model.get("steps") or []
            if s["tool"] != "computer_apps" and s["tool"].startswith("computer_") and str(s.get("window_id")) in windows]


def _apps(allowances: dict | None, bundle_id: str) -> list[dict] | None:
    apps = allowances.get("apps") if isinstance(allowances, dict) else None
    if not isinstance(apps, list):
        return None
    return [a for a in apps if isinstance(a, dict) and a.get("bundle_id") == bundle_id]


def _app_count(side) -> int | None:
    value = side.get("app") if isinstance(side, dict) else None
    return value if isinstance(value, int) else None


def verdicts(mode: str, obs: dict, allowances: dict | None) -> list[dict]:
    names = NAMES[mode]
    why = _precondition(obs)
    if why is not None:
        return [gap(name, why) for name in names]
    target = obs.get("target") or {}
    bundle_id, display = target.get("bundle_id"), target.get("display")
    ask = obs.get("ask") or {}
    devices = obs.get("devices") or {}
    before, after = _app_count(devices.get("before")), _app_count(devices.get("after"))
    entries = _apps(allowances, bundle_id)
    steps = _target_steps(obs)
    texts = [t for t in ask.get("texts") or [] if isinstance(t, str)]
    if mode == "allow":
        named = bool(ask.get("seen")) and bool(display) and any(display in t for t in texts)
        reads = [s for s in steps if s["tool"] == "computer_snapshot"]
        ran = bool(ask.get("answered")) and any(s.get("ok") is True and s.get("read") for s in reads)
        result = [ok(ASK_NAMES, named, {"seen": ask.get("seen"), "texts": texts[:12], "app": display}),
                  ok(STEP_RUNS, ran, {"answered": ask.get("answered"), "reads": reads})]
        if before is None or after is None:
            return [*result, gap(IDENTITY, {"reason": "the devices could not be read over HTTP", "devices": devices})]
        team = target.get("team_id")
        if not team:
            return [*result, gap(IDENTITY, {"reason": "the target app has no team id (codesign)", "target": target})]
        signed = entries is not None and len(entries) == 1 and entries[0].get("team_id") == team
        return [*result, ok(IDENTITY, signed and after == before + 1,
                            {"local_allowances": entries, "expected_team_id": team,
                             "device_app_count": {"before": before, "after": after}})]
    result = [ok(DECLINE_ASKED, bool(ask.get("seen")) and bool(ask.get("answered")),
                 {"seen": ask.get("seen"), "answered": ask.get("answered"), "texts": texts[:12]})]
    if before is None or after is None:
        result.append(gap(NOT_ADDED, {"reason": "the devices could not be read over HTTP", "devices": devices}))
    else:
        result.append(ok(NOT_ADDED, entries == [] and after == before,
                         {"local_allowances": entries, "device_app_count": {"before": before, "after": after}}))
    sent = bool(steps) and all(s.get("ok") is False and s.get("nothing_changed") and not s.get("read") for s in steps)
    result.append(ok(NOTHING_SENT, sent, {"steps": steps}))
    return result


# ------------------------------------------------------------------ given and readbacks (macOS only)

def team_of(codesign_output: str) -> str | None:
    found = re.search(r"^TeamIdentifier=([A-Z0-9]{10})$", codesign_output, re.MULTILINE)
    return found.group(1) if found else None


def identity(app: Path) -> dict:
    """Bundle id, display name and team id of the target app, read with plutil and codesign."""
    plist = subprocess.run(["/usr/bin/plutil", "-extract", "CFBundleIdentifier", "raw", "-o", "-",
                            str(app / "Contents/Info.plist")], capture_output=True, text=True, timeout=10)
    signed = subprocess.run(["/usr/bin/codesign", "-dv", "--verbose=2", str(app)], capture_output=True, text=True,
                            timeout=20)
    return {"path": str(app), "bundle_id": plist.stdout.strip() or None, "display": app.name.removesuffix(".app"),
            "team_id": team_of(signed.stderr)}


def _tcc(sql: str) -> subprocess.CompletedProcess:
    return subprocess.run(["sudo", "-n", "/usr/bin/sqlite3", TCC_DB, sql], capture_output=True, text=True, timeout=15)


def grant_permissions(bundle_id: str) -> dict:
    """Given: Accessibility and Screen Recording for the signed Desktop; records what this run inserted."""
    if not re.fullmatch(r"[A-Za-z0-9.-]+", bundle_id):
        raise ValueError("bundle id required")
    inserted, outcome = [], {}
    for service in TCC_SERVICES:
        present = _tcc(f"SELECT auth_value FROM access WHERE service='{service}' AND client='{bundle_id}';")
        if present.returncode == 0 and present.stdout.strip() == "2":
            outcome[service] = "already granted"
            continue
        added = _tcc("INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, "
                     f"auth_version, flags, last_modified) VALUES ('{service}', '{bundle_id}', 0, 2, 4, 1, 0, "
                     f"{int(time.time())});")
        outcome[service] = "granted" if added.returncode == 0 else ("not granted: " + added.stderr.strip()[:160])
        if added.returncode == 0:
            inserted.append(service)
    return {"bundle_id": bundle_id, "services": outcome, "inserted": inserted}


def revoke_permissions(grants: dict) -> None:
    """Takes back only the grants this run inserted."""
    for service in grants.get("inserted") or []:
        _tcc(f"DELETE FROM access WHERE service='{service}' AND client='{grants['bundle_id']}';")


def app_counts(origin: str, key: str, since: float) -> dict | None:
    device = personal_browser.this_device(personal_browser.devices(origin, key), since)
    counts = (device or {}).get("allowance_counts")
    return {"device_id": device.get("id"), **counts} if device and isinstance(counts, dict) else None


def _person(engine, runtime: Path) -> tuple[str, str]:
    """The fixture person and workspace: the fixture's setup file when present, else read through the readback key.

    The readback key is the bootstrap admin key, which the Engine issues to the workspace's system account
    (apps/engine/src/onboarding/bootstrap.ts consume), so its whoami is not the person the Cockpit signs in as.
    The person is the workspace user with the OIDC fixture's email.
    """
    setup = runtime / "bundled-server-oidc/config/vault-setup.json"
    if setup.exists():
        cfg = json.loads(setup.read_text())
        return str(UUID(cfg["user_id"])), str(UUID(cfg["tenant_id"]))
    who = engine.get("/v1/identity/whoami")
    tenant = str(UUID(str(who.get("tenant_id") or (who.get("tenant") or {}).get("id"))))
    if who.get("kind") == "user":
        return str(UUID(str(who.get("id")))), tenant
    users = (engine.get("/v1/identity/users?limit=200") or {}).get("items") or []
    matches = [u for u in users if str(u.get("email") or "").casefold() == FIXTURE_EMAIL]
    if len(matches) != 1:
        raise RuntimeError(f"the workspace has {len(matches)} users for the fixture person, expected exactly one")
    return str(UUID(str(matches[0]["id"]))), tenant


def open_target(app: Path, work: Path, nonce: str) -> subprocess.Popen:
    """One window of the target app, in a profile of its own so no other instance is touched."""
    name = subprocess.run(["/usr/bin/plutil", "-extract", "CFBundleExecutable", "raw", "-o", "-",
                           str(app / "Contents/Info.plist")], capture_output=True, text=True, timeout=10).stdout.strip()
    executable = app / "Contents/MacOS" / name
    if not name or not executable.is_file():
        raise RuntimeError(f"the target app {app} has no executable")
    data = work / "target-app-profile"
    data.mkdir(exist_ok=True)
    page = f"data:text/html,<title>QA app ask {nonce}</title><h1>QA app ask {nonce}</h1>"
    return subprocess.Popen([str(executable), f"--user-data-dir={data}", "--no-first-run", "--no-default-browser-check",
                             "--new-window", page], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            start_new_session=True)


def _stop(process: subprocess.Popen) -> None:
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def chat_options(work: Path) -> dict:
    """How the app-ask chat is opened. Its first turn waits on the Desktop's native ask, which this harness answers
    only after the chat is reported, so the driver reports the chat without waiting for the turn to end
    (journeys.yml run 50748592633). The driver's stderr stays in the journey's evidence."""
    return {"await_turn": False, "stderr_path": work / "app-ask-chat-driver.log"}


def run(ctx, mode: str, desktop_steps, deadline: float, *, engine_factory, open_chat, configure_model) -> dict:
    """Drives one app-ask journey after sign-in and personal use; returns the observation for `verdicts`."""
    origin, key = ctx.signin_origin, os.environ.get("QA_SIGNIN_READBACK_KEY") or ""
    runtime = Path(os.environ["QA_RUNTIME"])
    target = identity(TARGET_APP)
    obs: dict = {"target": target, "permissions": getattr(ctx, "app_grants", None)}
    if not target["bundle_id"]:
        return {**obs, "error": f"the target app {TARGET_APP} is not installed on this runner"}
    wanted = prompt(mode, target["display"])
    with ExitStack() as cleanup:
        private = Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="app-ask-")))
        record = private / "model-requests.jsonl"
        # Runs last, before the temporary folder is removed, also when a step below fails.
        cleanup.callback(lambda: write_model_evidence(read_records(record), wanted,
                                                      ctx.work / "app-ask-model-requests.jsonl"))
        before = app_counts(origin, key, ctx.phase_starts[0])
        device_id = (before or {}).get("device_id")
        obs["device_id"] = device_id
        server = serve(record, lambda body: decide(body, wanted, mode, target["bundle_id"], device_id))
        cleanup.callback(server.server_close)
        cleanup.callback(server.shutdown)
        window = open_target(TARGET_APP, private, ctx.nonce)
        cleanup.callback(_stop, window)  # before the temporary folder with its profile is removed
        engine = engine_factory(origin, key)
        person, tenant = _person(engine, runtime)
        configure_model(engine, tenant, f"http://127.0.0.1:{server.server_address[1]}",
                        Path(os.environ["QA_SIGNIN_ENGINE_LOG"]), deadline)
        time.sleep(3)  # the target window settles before the chat lists windows
        obs["allowances_before"] = _apps(ctx.read_json("local-allowances.json"), target["bundle_id"])
        with open_chat(origin, person, wanted, deadline, **chat_options(ctx.work)) as chat:
            obs["chat_id"] = chat.id
            transcript = desktop_steps(ctx.work / f"app-ask-{mode}", ask_steps(mode, target["display"]),
                                       limit=ASK_SECONDS + 40)
            captures = transcript.get("captures") or {}
            seen = transcript.get("status") == "completed" or "ask_texts" in captures
            obs["ask"] = {"seen": seen, "texts": captures.get("ask_texts") or [],
                          "answered": transcript.get("status") == "completed",
                          "still_open": captures.get("ask_still_open"), "driver_status": transcript.get("status")}
            until = min(deadline - 20, time.time() + TURN_SECONDS)
            while time.time() < until and not summarize(read_records(record), wanted, target["bundle_id"])["finished"]:
                time.sleep(1)
        obs["model"] = summarize(read_records(record), wanted, target["bundle_id"])
        after = app_counts(origin, key, ctx.phase_starts[0])
        until = min(deadline - 15, time.time() + DEVICE_SECONDS)
        while mode == "allow" and time.time() < until and before and after and after.get("app") == before.get("app"):
            time.sleep(2)
            after = app_counts(origin, key, ctx.phase_starts[0])
        obs["devices"] = {"before": before, "after": after}
    return obs
