"""Verdicts, scripted model and shell of desktop-allowed-app-survives-relaunch (QA-14485).

Phase 0 is the QA-14480 allow leg (app_ask.run in mode "allow"): the person asks the chat to read a window of an
app that is not allowed and answers the Desktop's ask with **Allow**. The phase ends with SubKit Desktop quit.
Phase 1 relaunches the signed app on the same profile; then the person asks the chat to use the same app again.

Channels independent of the Desktop window: `local-allowances.json` of the relaunched profile, the Engine's tool
results the scripted model receives in the second chat, GET /v1/devices `allowance_counts.app`. The Desktop is
probed through Accessibility for a new ask; when one appears it is answered with **Don’t allow** so the step ends.
"""
from __future__ import annotations

import os
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path

import app_ask

PROBE_SECONDS = 25
STAYS = ("the app stays allowed after a relaunch (local-allowances.json keeps bundle id and team id, the listing "
         "offers its window without needs_allowance, GET /v1/devices allowance_counts.app unchanged)")
NO_NEW_ASK = "no new ask appears (no “Allow SubKit to use …” in the Desktop, no tool result says SubKit asked)"
NAMES = (STAYS, NO_NEW_ASK)


def prompt(display: str) -> str:
    return f"Use {display} on my Mac again: read its window and tell me what it shows."


def probe_steps(display: str) -> list[dict]:
    """Driver steps while the second chat runs: watch for the app's ask, keep its texts and a screenshot."""
    title = app_ask.ASK_TITLE.format(app=display)
    return [{"op": "attach", "timeout": 20, "label": "relaunched signed app"},
            {"op": "probe_text", "any": [title, "Allow SubKit to use"], "contains": True, "timeout": PROBE_SECONDS,
             "as": "ask_seen"},
            {"op": "texts", "as": "ask_texts"},
            {"op": "screenshot", "name": "relaunch-ask-probe.png", "screen": True, "optional": True}]


def decline_steps() -> list[dict]:
    """Ends an unexpected ask so the chat step does not wait for it until the journey's deadline."""
    return [{"op": "attach", "timeout": 10, "label": "relaunched signed app"},
            {"op": "press", "any": [app_ask.BUTTONS["decline"]], "timeout": 10, "contains": False, "index": 0,
             "click": False, "roles": ["AXButton"]}]


# ------------------------------------------------------------------ scripted model

def decide(body: dict, wanted: str, bundle_id: str, device_id: str | None = None) -> dict | None:
    """List the windows, read the target's window once (allowed or not), then stop."""
    calls = app_ask.turn_calls(body, wanted)
    if calls is None:
        return None
    on_device = {"device_id": device_id} if device_id else {}
    if not calls:
        return {"name": "computer_apps", "args": on_device} if "computer_apps" in app_ask.tool_names(body) \
            else {"stop": "computer_apps_not_offered"}
    last = calls[-1]
    if last["name"] == "computer_apps":
        target = next((w for w in app_ask.windows_in(last["result"]) if w.get("bundle_id") == bundle_id), None)
        if target is None:
            return {"stop": "target_not_listed"}
        return {"name": "computer_snapshot", "args": {"window_id": target["window_id"], **on_device}}
    return None


# ------------------------------------------------------------------ verdicts

def _entries(allowances: dict | None, bundle_id: str | None) -> list[dict] | None:
    apps = allowances.get("apps") if isinstance(allowances, dict) else None
    if not isinstance(apps, list):
        return None
    return [a for a in apps if isinstance(a, dict) and a.get("bundle_id") == bundle_id]


def _app_count(side) -> int | None:
    value = side.get("app") if isinstance(side, dict) else None
    return value if isinstance(value, int) else None


def _first_leg_gap(first: dict, before_quit: dict | None) -> object | None:
    """The app must have been allowed from the ask before the relaunch, or the journey proves nothing."""
    if not first or first.get("error"):
        return {"reason": "the allow leg before the relaunch did not run", "error": (first or {}).get("error")}
    ask = first.get("ask") or {}
    target = first.get("target") or {}
    entries = _entries(before_quit, target.get("bundle_id"))
    if not (ask.get("seen") and ask.get("answered")) or not entries:
        return {"reason": "the app was not allowed from the ask before the relaunch",
                "ask": {k: ask.get(k) for k in ("seen", "answered", "driver_status")},
                "local_allowances_before_quit": entries}
    return None


def verdicts(first: dict, again: dict, before_quit: dict | None, after_relaunch: dict | None) -> list[dict]:
    why = _first_leg_gap(first, before_quit)
    if why is None and (not again or again.get("error")):
        why = {"reason": "the chat after the relaunch did not run", "error": (again or {}).get("error")}
    model = (again or {}).get("model") or {}
    if why is None and not model.get("computer_offered"):
        why = {"reason": "the chat after the relaunch offered no app tools (computer_apps)", "stops": model.get("stops")}
    if why is None and not model.get("target_windows"):
        why = {"reason": "the target app's window was not listed after the relaunch", "steps": model.get("steps")}
    if why is not None:
        return [app_ask.gap(name, why) for name in NAMES]
    target = first.get("target") or {}
    bundle_id, team = target.get("bundle_id"), target.get("team_id")
    entries = _entries(after_relaunch, bundle_id)
    listed = [w for s in model.get("steps") or [] for w in s.get("target_windows") or []]
    allowed_listing = bool(listed) and all(w.get("needs_allowance") is not True for w in listed)
    allowed_after = _app_count(((first.get("devices") or {}).get("after")))
    relaunched = _app_count(((again.get("devices") or {}).get("after")))
    observed = {"local_allowances_after_relaunch": entries, "expected_team_id": team, "listed": listed,
                "device_app_count": {"after_allow": allowed_after, "after_relaunch": relaunched}}
    if allowed_after is None or relaunched is None:
        stays = app_ask.gap(STAYS, {"reason": "the devices could not be read over HTTP", **observed})
    else:
        kept = entries is not None and len(entries) == 1 and (not team or entries[0].get("team_id") == team)
        stays = app_ask.ok(STAYS, kept and allowed_listing and relaunched == allowed_after, observed)
    ask = again.get("ask") or {}
    asked = [s for s in model.get("steps") or [] if "asked the person" in str(s.get("message") or "")]
    if ask.get("seen") is None:
        no_ask = app_ask.gap(NO_NEW_ASK, {"reason": "the relaunched Desktop could not be probed for an ask",
                                          "ask": ask})
    else:
        no_ask = app_ask.ok(NO_NEW_ASK, ask.get("seen") is False and not asked,
                            {"ask_seen": ask.get("seen"), "declined": ask.get("declined"),
                             "texts": [t for t in ask.get("texts") or [] if "Allow SubKit" in str(t)][:6],
                             "asked_results": asked, "steps": model.get("steps")})
    return [stays, no_ask]


# ------------------------------------------------------------------ shell (macOS only)

def again(ctx, desktop_steps, deadline: float, *, engine_factory, open_chat, configure_model) -> dict:
    """The second chat on the relaunched app; returns the observation for `verdicts`."""
    first = ctx.app_ask or {}
    target = first.get("target") or app_ask.identity(app_ask.TARGET_APP)
    if not target.get("bundle_id"):
        return {"error": f"the target app {app_ask.TARGET_APP} is not installed on this runner"}
    origin, key = ctx.signin_origin, os.environ.get("QA_SIGNIN_READBACK_KEY") or ""
    runtime = Path(os.environ["QA_RUNTIME"])
    wanted = prompt(target["display"])
    obs: dict = {"target": target}
    with ExitStack() as cleanup:
        private = Path(cleanup.enter_context(tempfile.TemporaryDirectory(prefix="relaunch-ask-")))
        record = private / "model-requests.jsonl"
        cleanup.callback(lambda: app_ask.write_model_evidence(app_ask.read_records(record), wanted,
                                                              ctx.work / "relaunch-model-requests.jsonl"))
        before = app_ask.app_counts(origin, key, ctx.phase_starts[0])
        device_id = (before or {}).get("device_id")
        obs["device_id"] = device_id
        server = app_ask.serve(record, lambda body: decide(body, wanted, target["bundle_id"], device_id))
        cleanup.callback(server.server_close)
        cleanup.callback(server.shutdown)
        window = app_ask.open_target(app_ask.TARGET_APP, private, ctx.nonce)
        cleanup.callback(app_ask._stop, window)
        engine = engine_factory(origin, key)
        person, tenant = app_ask._person(engine, runtime)
        configure_model(engine, tenant, f"http://127.0.0.1:{server.server_address[1]}",
                        Path(os.environ["QA_SIGNIN_ENGINE_LOG"]), deadline)
        time.sleep(3)
        with open_chat(origin, person, wanted, deadline, **app_ask.chat_options(ctx.work)) as chat:
            obs["chat_id"] = chat.id
            transcript = desktop_steps(ctx.work / "relaunch-ask", probe_steps(target["display"]),
                                       limit=PROBE_SECONDS + 40)
            captures = transcript.get("captures") or {}
            seen = captures.get("ask_seen")
            obs["ask"] = {"seen": seen if isinstance(seen, bool) else None, "texts": captures.get("ask_texts") or [],
                          "driver_status": transcript.get("status")}
            if seen is True:
                declined = desktop_steps(ctx.work / "relaunch-ask-decline", decline_steps(), limit=30)
                obs["ask"]["declined"] = declined.get("status") == "completed"
            until = min(deadline - 20, time.time() + app_ask.TURN_SECONDS)
            while time.time() < until and not app_ask.summarize(app_ask.read_records(record), wanted,
                                                                target["bundle_id"])["finished"]:
                time.sleep(1)
        obs["model"] = app_ask.summarize(app_ask.read_records(record), wanted, target["bundle_id"])
        # Read while the relaunched process still runs: what the fresh process keeps, not what it wrote on quit.
        obs["allowances"] = ctx.read_json("local-allowances.json")
        obs["devices"] = {"before": before, "after": app_ask.app_counts(origin, key, ctx.phase_starts[0])}
    return obs
