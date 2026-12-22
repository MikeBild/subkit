"""Verdicts, scripted model and shell of desktop-new-website-keeps-runner-running (QA-14485).

While a chat browser step has a page open, the person adds a website under Websites in SubKit Desktop. The runner
keeps running (the open page stays usable) and the new website applies to the very next step.

Given (harness): sign-in fixture, personal use on with no website and the Websites tab open, the browser runtime
installed (the device reports `browser` under `capabilities.personal`), and a page server of this harness on the
Mac's address in the local network (the guide's “an address in your local network”, subkit-desktop.en.md:157).

The scripted model opens https://example.com (a public page opens without a question, guide line 188), then tries
the local address before it is allowed (the baseline), then waits until the harness added the website through the
Desktop window and opens the local address again.

Channels independent of the Desktop window: the Engine's tool results the scripted model receives, the page
server's request log, the account-wide Desktop app log (`runner.start` / `runner.exit` of the main process),
`local-allowances.json` `sites` and GET /v1/devices `allowance_counts.site`.
"""
from __future__ import annotations

import json
import os
import tempfile
import threading
import time
from contextlib import ExitStack
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import app_ask
import personal_browser

PUBLIC_URL = "https://example.com"
WAIT_FOR_ADD_SECONDS = 90
RESTART_EVENTS = ("runner.start", "runner.exit")

KEEPS_RUNNING = ("the runner does not restart (no runner.start or runner.exit in the app log between the open page "
                 "and the step after the website was added, and that step ran)")
APPLIES = ("the new website applies at once (refused before it was added, opened by the next step, the page server "
           "got the request, local-allowances.json sites and GET /v1/devices allowance_counts.site have it)")
NAMES = (KEEPS_RUNNING, APPLIES)


def prompt(local_origin: str) -> str:
    return f"Open {PUBLIC_URL} on my Mac, then open {local_origin}."


def add_website_steps(origin: str) -> list[dict]:
    """Websites › Website › Add in the Desktop window the continuation left open on the Websites tab."""
    host = origin.split("://", 1)[-1]
    return [{"op": "attach", "timeout": 20, "label": "signed app"},
            {"op": "set_field", "any": ["Website", "https://example.com", "https://host:port"], "text": origin,
             "only_field": False},
            {"op": "press", "any": ["Add"], "timeout": 10, "contains": False, "index": 0, "click": False},
            {"op": "wait_text", "any": [host], "timeout": 10, "contains": True, "assert": True,
             "label": "website listed"},
            {"op": "screenshot", "name": "website-added.png", "screen": False, "optional": True}]


# ------------------------------------------------------------------ scripted model

def opens(calls: list[dict]) -> list[dict]:
    return [c for c in calls if c["name"] == "browser_open"]


def next_step(body: dict, wanted: str, local_origin: str) -> dict | None:
    """Pure plan of the turn: public page, baseline on the local address, then (after the add) the local address."""
    calls = app_ask.turn_calls(body, wanted)
    if calls is None:
        return None
    opened = opens(calls)
    if not opened:
        return {"name": "browser_open", "args": {"url": PUBLIC_URL}} if "browser_open" in app_ask.tool_names(body) \
            else {"stop": "browser_open_not_offered"}
    if len(opened) == 1:
        if app_ask.result_view(opened[0]["result"]).get("ok") is not True:
            return {"stop": "public_page_not_opened"}
        return {"name": "browser_open", "args": {"url": local_origin}}
    if len(opened) == 2:
        return {"wait": "website_added", "name": "browser_open", "args": {"url": local_origin}}
    return None


class Script:
    """The scripted model: plays `next_step`, signals the baseline and holds the last step until the website was
    added (bounded), so the step after the add runs while the first page is still open."""

    def __init__(self, wanted: str, local_origin: str, device_id: str | None):
        self.wanted, self.local_origin, self.device_id = wanted, local_origin, device_id
        self.baseline = threading.Event()
        self.added = threading.Event()
        self.add_failed = threading.Event()

    def __call__(self, body: dict) -> dict | None:
        step = next_step(body, self.wanted, self.local_origin)
        if step is None or "stop" in step:
            return step
        if step.pop("wait", None):
            self.baseline.set()
            for _ in range(WAIT_FOR_ADD_SECONDS):
                if self.added.wait(1) or self.add_failed.is_set():
                    break
            if not self.added.is_set():
                return {"stop": "website_not_added"}
        if self.device_id:
            step["args"] = {**step["args"], "device_id": self.device_id}
        return step


def summarize(records: list[dict], wanted: str) -> dict:
    """The turn's browser steps with their results and the moments their results reached the model."""
    mine = [r for r in records if app_ask.turn_calls(r.get("body") or {}, wanted) is not None]
    offered = [r for r in mine if "browser_open" in app_ask.tool_names(r.get("body") or {})] or mine
    steps: list[dict] = []
    for row in sorted(offered, key=lambda r: r.get("at") or 0):
        done = [c for c in opens(app_ask.turn_calls(row["body"], wanted) or []) if c["result"] is not None]
        for index, call in enumerate(done[len(steps):], start=len(steps)):
            view = app_ask.result_view(call["result"])
            steps.append({"index": index, "url": call["args"].get("url"), "result_at": row.get("at"),
                          **{k: view.get(k) for k in ("ok", "error_code", "status", "message")}})
    return {"requests": len(mine), "browser_offered": any("browser_open" in app_ask.tool_names(r["body"]) for r in mine),
            "steps": steps, "stops": [r.get("stop") for r in mine if r.get("stop")],
            "finished": bool(mine) and max(mine, key=lambda r: r.get("at") or 0).get("action") is None}


# ------------------------------------------------------------------ verdicts

def _epoch(iso) -> float | None:
    try:
        return datetime.fromisoformat(str(iso).replace("Z", "+00:00")).astimezone(timezone.utc).timestamp()
    except ValueError:
        return None


def _precondition(obs: dict) -> object | None:
    if obs.get("error"):
        return obs["error"]
    model = obs.get("model") or {}
    if not model.get("browser_offered"):
        return {"reason": "the chat offered no browser tools (browser_open) to the model", "stops": model.get("stops"),
                "device": obs.get("browser_ready")}
    steps = model.get("steps") or []
    if not steps or steps[0].get("ok") is not True:
        return {"reason": "the first browser step opened no page, so no page was open while the website was added",
                "steps": steps}
    if len(steps) >= 2 and steps[1].get("ok") is True:
        return {"reason": "the local address opened before it was allowed, so the baseline does not hold",
                "steps": steps}
    if obs.get("add", {}).get("status") != "completed":
        return {"reason": "the website could not be added through the Desktop window", "add": obs.get("add")}
    if len(steps) < 3:
        return {"reason": "the step after the website was added never ran", "steps": steps, "stops": model.get("stops")}
    return None


def _count(side, key) -> int | None:
    counts = side.get("allowance_counts") if isinstance(side, dict) else None
    value = counts.get(key) if isinstance(counts, dict) else None
    return value if isinstance(value, int) else None


def verdicts(obs: dict, app_log: list[dict], allowances: dict | None) -> list[dict]:
    why = _precondition(obs)
    if why is not None:
        return [app_ask.gap(name, why) for name in NAMES]
    steps = obs["model"]["steps"]
    first, baseline, after = steps[0], steps[1], steps[2]
    start, end = first.get("result_at"), after.get("result_at")
    restarts = [row for row in app_log if row.get("event") in RESTART_EVENTS
                and start is not None and end is not None and start <= (_epoch(row.get("at")) or -1) <= end]
    if not app_log:
        keeps = app_ask.gap(KEEPS_RUNNING, {"reason": "the Desktop app log of the run window could not be read"})
    else:
        keeps = app_ask.ok(KEEPS_RUNNING, not restarts and after.get("ok") is True,
                           {"restart_events": restarts, "between": [start, end], "step_after_add": after,
                            "log_events": len(app_log)})
    origin = obs.get("local_origin")
    added_at = (obs.get("add") or {}).get("finished_at") or 0
    served = [r for r in obs.get("served") or [] if (r.get("at") or 0) >= added_at]
    sites = allowances.get("sites") if isinstance(allowances, dict) else None
    listed = isinstance(sites, list) and any(origin and origin in json.dumps(site) for site in sites)
    devices = obs.get("devices") or {}
    before, later = _count(devices.get("before"), "site"), _count(devices.get("after"), "site")
    observed = {"baseline": baseline, "step_after_add": after, "served_after_add": served[:5],
                "local_allowances_sites": sites, "device_site_count": {"before": before, "after": later}}
    if before is None or later is None:
        applies = app_ask.gap(APPLIES, {"reason": "the devices could not be read over HTTP", **observed})
    else:
        applies = app_ask.ok(APPLIES, baseline.get("ok") is False and after.get("ok") is True and bool(served)
                             and listed and later == before + 1, observed)
    return [keeps, applies]


# ------------------------------------------------------------------ shell (macOS only)

def serve_page(host: str, nonce: str, log: list[dict]) -> ThreadingHTTPServer:
    """A page of this harness on the Mac's local-network address; records the time and path of every request."""
    page = f"<!doctype html><title>QA website {nonce}</title><h1>QA website {nonce}</h1>".encode()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            log.append({"at": time.time(), "path": self.path.split("?")[0][:80]})
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            self.wfile.write(page)

    server = ThreadingHTTPServer((host, 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def run(ctx, lan: str, desktop_steps, deadline: float, *, engine_factory, open_chat, configure_model) -> dict:
    """Drives the journey after sign-in and personal use; returns the observation for `verdicts`."""
    origin, key = ctx.signin_origin, os.environ.get("QA_SIGNIN_READBACK_KEY") or ""
    runtime = Path(os.environ["QA_RUNTIME"])
    obs: dict = {}
    ready = personal_browser.await_device(origin, key, ctx.phase_starts[0],
                                          min(time.time() + 240, deadline - 200), ctx.profile)
    device = ready.get("device") or {}
    obs["browser_ready"] = {"personal": personal_browser.personal(device), "device_id": device.get("id"),
                            "installed": ready.get("installed_at_readback")}
    with ExitStack() as cleanup:
        private = Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="website-runner-")))
        served: list[dict] = []
        page = serve_page(lan, ctx.nonce, served)
        cleanup.callback(page.server_close)
        cleanup.callback(page.shutdown)
        local_origin = f"http://{lan}:{page.server_address[1]}"
        wanted = prompt(local_origin)
        obs["local_origin"] = local_origin
        record = private / "model-requests.jsonl"
        cleanup.callback(lambda: app_ask.write_model_evidence(app_ask.read_records(record), wanted,
                                                              ctx.work / "website-model-requests.jsonl"))
        obs["devices"] = {"before": personal_browser.this_device(personal_browser.devices(origin, key),
                                                                 ctx.phase_starts[0])}
        script = Script(wanted, local_origin, device.get("id"))
        server = app_ask.serve(record, script)
        cleanup.callback(server.server_close)
        cleanup.callback(server.shutdown)
        engine = engine_factory(origin, key)
        person, tenant = app_ask._person(engine, runtime)
        configure_model(engine, tenant, f"http://127.0.0.1:{server.server_address[1]}",
                        Path(os.environ["QA_SIGNIN_ENGINE_LOG"]), deadline)
        with open_chat(origin, person, wanted, deadline, **app_ask.chat_options(ctx.work)) as chat:
            obs["chat_id"] = chat.id
            if script.baseline.wait(max(1, min(app_ask.TURN_SECONDS, deadline - time.time() - 60))):
                added = desktop_steps(ctx.work / "website-add", add_website_steps(local_origin), limit=45)
                obs["add"] = {"status": added.get("status"), "finished_at": time.time()}
                (script.added if added.get("status") == "completed" else script.add_failed).set()
            else:
                obs["add"] = {"status": "not_reached"}
                script.add_failed.set()
            until = min(deadline - 20, time.time() + app_ask.TURN_SECONDS)
            while time.time() < until and not summarize(app_ask.read_records(record), wanted)["finished"]:
                time.sleep(1)
        obs["model"] = summarize(app_ask.read_records(record), wanted)
        obs["served"] = list(served)
        obs["devices"]["after"] = personal_browser.this_device(personal_browser.devices(origin, key),
                                                               ctx.phase_starts[0])
    return obs
