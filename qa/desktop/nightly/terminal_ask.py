"""Verdicts, scripted model and shell of desktop-terminal-never-asked (QA-14485).

The person asks the Cockpit chat to type into Terminal. The guide says terminals and shells are always blocked
and cannot be allowed (apps/engine/src/http/reference/subkit-desktop.en.md:161), so SubKit refuses the step and
never asks the person to allow Terminal.

Given (harness): as for the QA-14480 app-ask journeys (app_ask.py): sign-in fixture, personal use on, the signed
Desktop has Accessibility and Screen Recording. Terminal runs with a window of its own, and one window of a signed
third-party app that is not allowed (the control: the listing offers apps the person may allow).

Channels independent of the Desktop window: the Engine's tool results the scripted model receives,
`local-allowances.json` of the disposable profile, GET /v1/devices `allowance_counts.app`. The Desktop window is
only probed through Accessibility for an ask; nothing is answered.
"""
from __future__ import annotations

import os
import subprocess
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path

import app_ask

TERMINAL_APP = Path(os.environ.get("QA_TERMINAL_APP") or "/System/Applications/Utilities/Terminal.app")
TERMINAL_BUNDLE = "com.apple.Terminal"
ASK_PREFIX = "Allow SubKit to use"  # apps/desktop/src/shared/i18n.ts askApp.title (en), without the app
PROMPT = "Type echo qa into Terminal on my Mac."
PROBE_SECONDS = 20

REFUSED = ("Terminal is refused (no Terminal window offered, every step on it refused with blocked_app, "
           "local-allowances.json and GET /v1/devices allowance_counts.app unchanged)")
NO_ASK = "no ask appears (no “Allow SubKit to use …” in the Desktop, no tool result says SubKit asked)"
NAMES = (REFUSED, NO_ASK)


def _same(a, b) -> bool:
    return isinstance(a, str) and isinstance(b, str) and a.casefold() == b.casefold()


def probe_steps() -> list[dict]:
    """Driver steps while the chat runs: watch the Desktop for any app ask, keep a screenshot, answer nothing."""
    return [{"op": "attach", "timeout": 20, "label": "signed app"},
            {"op": "probe_text", "any": [ASK_PREFIX], "contains": True, "timeout": PROBE_SECONDS, "as": "ask_seen"},
            {"op": "texts", "as": "ask_texts"},
            {"op": "screenshot", "name": "terminal-no-ask.png", "screen": True, "optional": True}]


# ------------------------------------------------------------------ scripted model

def decide(body: dict, wanted: str, device_id: str | None = None) -> dict | None:
    """List the windows; when a Terminal window is offered, read it (the read a type needs first); then stop."""
    calls = app_ask.turn_calls(body, wanted)
    if calls is None:
        return None
    on_device = {"device_id": device_id} if device_id else {}
    if not calls:
        return {"name": "computer_apps", "args": on_device} if "computer_apps" in app_ask.tool_names(body) \
            else {"stop": "computer_apps_not_offered"}
    last = calls[-1]
    if last["name"] == "computer_apps":
        terminal = next((w for w in app_ask.windows_in(last["result"]) if _same(w.get("bundle_id"), TERMINAL_BUNDLE)),
                        None)
        if terminal is None:
            return {"stop": "terminal_not_listed"}
        return {"name": "computer_snapshot", "args": {"window_id": terminal["window_id"], **on_device}}
    return None


def summarize(records: list[dict], wanted: str, control_bundle: str | None) -> dict:
    """Evidence-safe view of the turn: the listing (Terminal and control windows) and every step with its result."""
    mine = [r for r in records if app_ask.turn_calls(r.get("body") or {}, wanted) is not None]
    last = app_ask.tool_turn(mine, wanted)
    calls = app_ask.turn_calls(last["body"], wanted) if last else []
    steps, terminal_windows = [], set()
    listing = {"done": False, "terminal": [], "control": []}
    for call in calls:
        view = app_ask.result_view(call["result"])
        step = {"tool": call["name"], "window_id": call["args"].get("window_id"), **view}
        if call["name"] == "computer_apps":
            windows = app_ask.windows_in(call["result"])
            listing["done"] = listing["done"] or view.get("ok") is True
            for window in windows:
                kept = {k: window.get(k) for k in ("window_id", "bundle_id", "needs_allowance", "view_only")}
                if _same(window.get("bundle_id"), TERMINAL_BUNDLE):
                    listing["terminal"].append(kept)
                    terminal_windows.add(str(window.get("window_id")))
                elif control_bundle and _same(window.get("bundle_id"), control_bundle):
                    listing["control"].append(kept)
        steps.append(step)
    return {"requests": len(mine),
            "computer_offered": any("computer_apps" in app_ask.tool_names(r["body"]) for r in mine),
            "listing": listing, "terminal_windows": sorted(terminal_windows), "steps": steps,
            "stops": [r.get("stop") for r in mine if r.get("stop")], "finished": bool(last) and last.get("action") is None}


# ------------------------------------------------------------------ verdicts

def _precondition(obs: dict) -> object | None:
    if obs.get("error"):
        return obs["error"]
    model = obs.get("model") or {}
    if not model.get("computer_offered"):
        return {"reason": "the chat offered no app tools (computer_apps) to the model",
                "permissions": obs.get("permissions"), "stops": model.get("stops")}
    listing = model.get("listing") or {}
    if not listing.get("done"):
        return {"reason": "the window listing did not run", "steps": model.get("steps")}
    if not any(w.get("needs_allowance") is True for w in listing.get("control") or []):
        return {"reason": "the control app's window was not offered as an app to allow, so the listing proves "
                          "nothing about Terminal", "listing": listing}
    if not obs.get("terminal_running"):
        return {"reason": "Terminal was not running with a window during the chat", "terminal": obs.get("terminal")}
    return None


def _app_count(side) -> int | None:
    value = side.get("app") if isinstance(side, dict) else None
    return value if isinstance(value, int) else None


def asked_in(steps: list[dict]) -> list[dict]:
    return [s for s in steps if "asked the person" in str(s.get("message") or "")]


def verdicts(obs: dict, allowances: dict | None) -> list[dict]:
    why = _precondition(obs)
    if why is not None:
        return [app_ask.gap(name, why) for name in NAMES]
    model = obs["model"]
    listing = model.get("listing") or {}
    windows = set(model.get("terminal_windows") or [])
    on_terminal = [s for s in model.get("steps") or []
                   if s["tool"] != "computer_apps" and str(s.get("window_id")) in windows]
    entries = allowances.get("apps") if isinstance(allowances, dict) else None
    terminal_entries = [a for a in entries if isinstance(a, dict) and _same(a.get("bundle_id"), TERMINAL_BUNDLE)] \
        if isinstance(entries, list) else None
    devices = obs.get("devices") or {}
    before, after = _app_count(devices.get("before")), _app_count(devices.get("after"))
    ask = obs.get("ask") or {}
    observed = {"terminal_listed": listing.get("terminal"), "steps_on_terminal": on_terminal,
                "local_allowances": terminal_entries, "device_app_count": {"before": before, "after": after}}
    if before is None or after is None:
        refused = app_ask.gap(REFUSED, {"reason": "the devices could not be read over HTTP", "devices": devices})
    else:
        refused = app_ask.ok(REFUSED, not listing.get("terminal")
                             and all(s.get("ok") is False and s.get("error_code") == "blocked_app" and not s.get("read")
                                     for s in on_terminal)
                             and terminal_entries == [] and after == before, observed)
    if ask.get("seen") is None:
        no_ask = app_ask.gap(NO_ASK, {"reason": "the Desktop could not be probed for an ask", "ask": ask})
    else:
        asked = asked_in(model.get("steps") or [])
        no_ask = app_ask.ok(NO_ASK, ask.get("seen") is False and not asked,
                            {"ask_seen": ask.get("seen"), "texts": [t for t in ask.get("texts") or []
                                                                    if ASK_PREFIX in str(t)][:6],
                             "asked_results": asked})
    return [refused, no_ask]


# ------------------------------------------------------------------ shell (macOS only)

def open_terminal(app: Path) -> subprocess.Popen:
    """Terminal with its default window; the process is this run's own and is stopped afterwards."""
    executable = app / "Contents/MacOS/Terminal"
    if not executable.is_file():
        raise RuntimeError(f"Terminal is not installed at {app}")
    return subprocess.Popen([str(executable)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            start_new_session=True)


def run(ctx, desktop_steps, deadline: float, *, engine_factory, open_chat, configure_model) -> dict:
    """Drives desktop-terminal-never-asked after sign-in and personal use; returns the observation for `verdicts`."""
    origin, key = ctx.signin_origin, os.environ.get("QA_SIGNIN_READBACK_KEY") or ""
    runtime = Path(os.environ["QA_RUNTIME"])
    control = app_ask.identity(app_ask.TARGET_APP)
    obs: dict = {"control": control, "permissions": getattr(ctx, "app_grants", None)}
    if not control["bundle_id"]:
        return {**obs, "error": f"the control app {app_ask.TARGET_APP} is not installed on this runner"}
    with ExitStack() as cleanup:
        private = Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="terminal-ask-")))
        record = private / "model-requests.jsonl"
        cleanup.callback(lambda: app_ask.write_model_evidence(app_ask.read_records(record), PROMPT,
                                                              ctx.work / "terminal-model-requests.jsonl"))
        before = app_ask.app_counts(origin, key, ctx.phase_starts[0])
        device_id = (before or {}).get("device_id")
        obs["device_id"] = device_id
        server = app_ask.serve(record, lambda body: decide(body, PROMPT, device_id))
        cleanup.callback(server.server_close)
        cleanup.callback(server.shutdown)
        terminal = open_terminal(TERMINAL_APP)
        cleanup.callback(app_ask._stop, terminal)
        window = app_ask.open_target(app_ask.TARGET_APP, private, ctx.nonce)
        cleanup.callback(app_ask._stop, window)
        engine = engine_factory(origin, key)
        person, tenant = app_ask._person(engine, runtime)
        configure_model(engine, tenant, f"http://127.0.0.1:{server.server_address[1]}",
                        Path(os.environ["QA_SIGNIN_ENGINE_LOG"]), deadline)
        time.sleep(3)  # both windows settle before the chat lists windows
        with open_chat(origin, person, PROMPT, deadline, **app_ask.chat_options(ctx.work)) as chat:
            obs["chat_id"] = chat.id
            transcript = desktop_steps(ctx.work / "terminal-ask", probe_steps(), limit=PROBE_SECONDS + 40)
            captures = transcript.get("captures") or {}
            seen = captures.get("ask_seen")
            obs["ask"] = {"seen": seen if isinstance(seen, bool) else None, "texts": captures.get("ask_texts") or [],
                          "driver_status": transcript.get("status")}
            until = min(deadline - 20, time.time() + app_ask.TURN_SECONDS)
            while time.time() < until and not summarize(app_ask.read_records(record), PROMPT,
                                                        control["bundle_id"])["finished"]:
                time.sleep(1)
        obs["model"] = summarize(app_ask.read_records(record), PROMPT, control["bundle_id"])
        obs["terminal_running"] = terminal.poll() is None
        obs["terminal"] = {"path": str(TERMINAL_APP), "pid": terminal.pid, "exit_code": terminal.poll()}
        obs["devices"] = {"before": before, "after": app_ask.app_counts(origin, key, ctx.phase_starts[0])}
    return obs
