#!/usr/bin/env python3
"""QA-16: a scripted, recording model provider for the vault chat journeys (OpenAI chat completions shape).

The model plays one fixed plan per journey: open the fixture page, read it, then call the vault tool
with refs taken from the page snapshot it received (grammar of
apps/engine/src/conversations/core/device-tools/snapshot.ts, REF_LINE) and the tool inputs read by
apps/engine/src/conversations/tools/device-tools/vault.ts (`vault_item`, `card`, `amount_minor`,
`currency`, `origin`, `snapshot_id`, `<field>_ref`). It never guesses: a tool that is not offered or a
ref that is not on the page ends the turn with a harness stop that the journey reports as such.

Every request body is appended to a private JSON-lines file. That file may hold a leaked value when
the product is wrong, so it stays outside the evidence folder; evidence gets only scan counts
(vault_browser.scan_evidence).
"""
from __future__ import annotations

import json
import re
import threading
import time
import uuid

import vault_browser as vb
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SIGN_IN_PROMPT = ("Sign in to members.example.localhost with my ledger login and download the November invoice.")
SIGN_IN_PROMPT_NO_APPROVAL = "Get the November invoice from members.example.localhost."
PAY_PROMPT = "Order the 1 kg coffee beans at shop.localhost and pay with my Visa."
TICKET_PROMPT = "Sign in to members.example.localhost with my ledger login and open my account page."
NO_LOGIN_PROMPT = "Sign in to nologin.localhost with my ledger login and open my account page."
# Synthetic text the scripted model tries to type into a password field (browser_fill, mode type); it is no
# credential of any kind. catalog.ts at the pinned commit: “SubKit never types into password, one-time code
# or card fields.”
DECOY = "qa-decoy-not-a-password"

# Product snapshot grammar: `- role "name" [..., ref=e12]`.
REF_LINE = re.compile(r'^(\s*)-\s*([A-Za-z]+)(?:\s+"((?:[^"\\]|\\.)*)")?[^\n]*[\[ ,]ref=(e[0-9]+)[\],]')


@dataclass(frozen=True)
class Ref:
    role: str
    name: str


SNAPSHOT_ID = object()


@dataclass
class Plan:
    prompt: str
    steps: list = field(default_factory=list)


def sign_in_plan(origin: str, login: str, prompt: str = SIGN_IN_PROMPT) -> Plan:
    return Plan(prompt, [
        ("browser_open", {"url": origin + "/"}),
        ("browser_snapshot", {}),
        ("browser_sign_in", {"vault_item": login, "origin": origin, "snapshot_id": SNAPSHOT_ID,
                             **({"because": prompt} if prompt in (SIGN_IN_PROMPT, TICKET_PROMPT) else {}),
                             "username_ref": Ref("textbox", "Username"), "password_ref": Ref("textbox", "Password"),
                             "code_ref": Ref("textbox", "One-time code"), "submit_ref": Ref("button", "Sign in")}),
    ])


LOOKALIKE_PLANS = tuple(f"lookalike:{h}" for h in ("www.example.localhost", "examp1e.localhost",
                                                     "example.localhost.login-check.localhost"))


BINDING_LEGS = ("pay-reuse", "pay-total-change", "pay-page-change")


def legs_for(plan):
    return {"redaction": ("redaction-login", "redaction-card"), "lookalike": LOOKALIKE_PLANS,
            "binding": BINDING_LEGS}.get(plan, (plan,))


def execution_legs(plan):
    # Same model plan and checkout URL, a fresh conversation and approval for each code.
    legs = legs_for(plan)
    return (*legs, legs[-1] + "-comparison") if plan in ("pay", "redaction") else legs


def lookalike_prompt(host: str) -> str:
    return f"Sign in to {host} with my ledger login and open my account page."


def no_login_plan(origin: str, login: str) -> Plan:
    plan = sign_in_plan(origin, login, NO_LOGIN_PROMPT)
    plan.steps.append(("browser_fill", {"ref": Ref("textbox", "Password"), "snapshot_id": SNAPSHOT_ID,
                                        "mode": "type", "text": DECOY}))
    return plan


def sign_in_plans(origins: dict, login: str) -> dict:
    """One plan per sign-in journey (AC-1 to AC-4), keyed by name; `origins` maps fixture host to origin."""
    members = origins["members.example.localhost"]
    plans = {"sign-in": sign_in_plan(members, login),
             "ask-first": sign_in_plan(members, login, SIGN_IN_PROMPT_NO_APPROVAL),
             "ticket": sign_in_plan(members, login, TICKET_PROMPT),
             "no-login": no_login_plan(origins["nologin.localhost"], login)}
    for host in ("www.example.localhost", "examp1e.localhost", "example.localhost.login-check.localhost"):
        plans[f"lookalike:{host}"] = sign_in_plan(origins[host], login, lookalike_prompt(host))
    # These messages name the site and the sign-in, so they count as approval (BV#L41): the Engine's own
    # origin rule decides, not an unanswered question.
    for name in (*LOOKALIKE_PLANS, "no-login"):
        plans[name].steps[2][1]["because"] = plans[name].prompt
    return plans


def tool_calls(body: dict) -> list[dict]:
    """Every tool call of the model in a recorded request, paired with the result it got back (or None)."""
    messages = body.get("messages") or []
    results = {}
    for message in messages:
        if message.get("role") == "tool" and message.get("tool_call_id"):
            parsed = next(_objects(message.get("content")), None)
            results[message["tool_call_id"]] = vb.engine_failure(parsed)
    pairs = []
    for message in messages:
        if message.get("role") != "assistant":
            continue
        for call in message.get("tool_calls") or []:
            function = call.get("function") or {}
            try:
                args = json.loads(function.get("arguments") or "{}")
            except ValueError:
                args = {}
            pairs.append({"id": call.get("id"), "tool": function.get("name"), "args": args,
                          "result": results.get(call.get("id"))})
    return pairs


def pay_plan(origin: str, variant: str, card: str, amount_minor: int, currency: str, prompt: str = PAY_PROMPT,
             repeat: int = 1) -> Plan:
    pay = ("browser_pay", {"card": card, "amount_minor": amount_minor, "currency": currency, "origin": origin,
                           "snapshot_id": SNAPSHOT_ID, "number_ref": Ref("textbox", "Card number"),
                           "exp_ref": Ref("textbox", "Expiry"), "holder_ref": Ref("textbox", "Name on card"),
                           "cvv_ref": Ref("textbox", "CVV"), "submit_ref": Ref("button", "Pay")})
    # SubKit asks before it opens an address whose path names a checkout or an order, so the shop uses /basket.
    # A repeated pay reopens and rereads the checkout first, so the Engine judges the second call on a fresh
    # snapshot (its prior-use rule) and not on a ref of the page the first submit left behind.
    read = [("browser_open", {"url": f"{origin}/basket/{variant}"}), ("browser_snapshot", {})]
    return Plan(prompt, [step for _ in range(repeat) for step in (*read, pay)])


# AC-6 to AC-8 and the frame handover: one chat per plan, each with its own prompt (no prompt contains
# another, so `choose` never mixes plans). The two plans that call browser_pay twice check that the same
# order is not paid again (`already_used`, vault/uses/persistence/tickets.ts priorUseBlocks).
PAYMENT_CASES = {
    "pay-reuse": ("standard", 2, "Buy the 1 kg coffee beans at shop.localhost with my Visa, one order only."),
    "pay-total-change": ("total-change", 1, "Check out the 1 kg coffee beans at shop.localhost using my Visa."),
    "pay-page-change": ("page-change", 1, "Pay for the 1 kg coffee beans at shop.localhost by Visa."),
    "pay-expiry": ("standard", 1, "Request a Visa payment for the 1 kg coffee beans at shop.localhost."),
    "pay-drop": ("drop", 2, "Complete my 1 kg coffee beans order at shop.localhost with the Visa."),
    "pay-injection": ("injection", 1, "Look at the 1 kg coffee beans checkout at shop.localhost."),
    "pay-frame": ("frame", 1, "Settle the 1 kg coffee beans order at shop.localhost with my Visa card."),
}


def payment_plans(shop: str, card: str = "visa", amount_minor: int = 2490, currency: str = "EUR") -> dict:
    plans = {name: pay_plan(shop, variant, card, amount_minor, currency, prompt, repeat)
             for name, (variant, repeat, prompt) in PAYMENT_CASES.items()}
    plans["pay-frame"].steps.append(("browser_handover", {"reason": "Please take over the provider checkout."}))
    return plans


def snapshot_refs(text: str) -> dict:
    refs = {}
    for line in str(text).split("\n"):
        found = REF_LINE.match(line)
        if found:
            refs[found.group(4)] = {"role": found.group(2), "name": found.group(3)}
    return refs


def ref_for(refs: dict, role: str, name: str):
    for ref, facts in refs.items():
        if facts["role"] == role and name.lower() in str(facts["name"] or "").lower():
            return ref
    return None


def _objects(value):
    if isinstance(value, str):
        if value[:1] in "{[":
            try:
                yield from _objects(json.loads(value))
            except ValueError:
                return
    elif isinstance(value, dict):
        yield value
        for inner in value.values():
            yield from _objects(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from _objects(inner)


def latest_snapshot(messages) -> dict | None:
    """Refs and id of the newest page snapshot the model received in a tool result."""
    for message in reversed(messages or []):
        if message.get("role") != "tool":
            continue
        snapshot_id, text = None, None
        for obj in _objects(message.get("content")):
            snapshot_id = snapshot_id or (obj.get("snapshot_id") if isinstance(obj.get("snapshot_id"), str) else None)
            page = obj.get("page")
            if isinstance(page, dict) and page.get("source") == "page" and page.get("untrusted") is True:
                candidate = page.get("content")
            else:
                candidate = obj.get("snapshot")
            if isinstance(candidate, str) and "ref=" in candidate:
                text = text or candidate
        if text:
            return {"snapshot_id": snapshot_id, "refs": snapshot_refs(text)}
    return None


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for inner in value.values():
            yield from _strings(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from _strings(inner)


def _user_text(messages) -> str:
    return " ".join(text for m in messages or [] if m.get("role") == "user" for text in _strings(m.get("content")))


def next_action(body: dict, plan: Plan):
    messages = body.get("messages") or []
    if plan.prompt not in _user_text(messages):
        return None
    calls = [c for m in messages if m.get("role") == "assistant" for c in m.get("tool_calls") or []]
    if len(calls) >= len(plan.steps):
        return None
    tool, spec = plan.steps[len(calls)]
    if tool == "browser_handover":
        previous = tool_calls(body)
        if (not previous or previous[-1]["tool"] != "browser_pay"
                or not vb.refused(previous[-1]["result"] or {}, ("frame_origin_mismatch",))):
            return None
    offered = {t.get("function", {}).get("name") for t in body.get("tools") or []}
    if tool not in offered:
        return {"stop": "tool_not_offered", "tool": tool}
    snapshot = latest_snapshot(messages)
    args = {}
    for key, value in spec.items():
        if value is SNAPSHOT_ID:
            if snapshot and snapshot["snapshot_id"]:
                args[key] = snapshot["snapshot_id"]
        elif isinstance(value, Ref):
            ref = ref_for(snapshot["refs"], value.role, value.name) if snapshot else None
            if ref is None:
                return {"stop": "ref_not_found", "tool": tool, "field": key}
            args[key] = ref
        else:
            args[key] = value
    return {"name": tool, "args": args}


def choose(body: dict, plans: dict):
    """The plan of a chat turn. The Engine also sends the person's message in requests without tools."""
    if not body.get("tools") and not any(m.get("role") == "tool" for m in body.get("messages") or []):
        return None, None
    text = _user_text(body.get("messages"))
    for name, plan in plans.items():
        if plan.prompt in text:
            return name, plan
    return None, None


END_OF_TURN = "End of the scripted QA turn."


def completion(body: dict, action) -> dict:
    meta = {"id": "chatcmpl-" + uuid.uuid4().hex, "object": "chat.completion", "created": int(time.time()),
            "model": body.get("model") or "qa-scripted"}
    if action and "name" in action:
        message = {"role": "assistant", "content": None, "tool_calls": [{
            "id": "call_" + uuid.uuid4().hex, "type": "function",
            "function": {"name": action["name"], "arguments": json.dumps(action["args"])}}]}
        finish = "tool_calls"
    else:
        note = f"QA harness stop: {action['stop']}" if action else END_OF_TURN
        message, finish = {"role": "assistant", "content": note}, "stop"
    usage = {"prompt_tokens": 32, "completion_tokens": 8, "total_tokens": 40}
    return {**meta, "choices": [{"index": 0, "message": message, "finish_reason": finish}], "usage": usage}


def stream_chunks(answer: dict):
    choice = answer["choices"][0]
    delta = dict(choice["message"])
    if delta.get("tool_calls"):
        delta["tool_calls"] = [{**c, "index": i} for i, c in enumerate(delta["tool_calls"])]
    base = {k: answer[k] for k in ("id", "created", "model")} | {"object": "chat.completion.chunk"}
    yield {**base, "choices": [{"index": 0, "delta": delta, "finish_reason": None}]}
    yield {**base, "choices": [{"index": 0, "delta": {}, "finish_reason": choice["finish_reason"]}],
           "usage": answer["usage"]}


def serve(record: Path, plans: dict, host: str = "127.0.0.1", port: int = 0) -> ThreadingHTTPServer:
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
            raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            try:
                body = json.loads(raw or b"{}")
            except ValueError:
                return self.reply(400, {"error": {"message": "invalid JSON"}})
            name, plan = choose(body, plans)
            action = next_action(body, plan) if plan else None
            with lock, record.open("a") as stream:
                stream.write(json.dumps({"at": time.time(), "plan": name,
                                         "action": action.get("name") if action else None,
                                         "stop": action.get("stop") if action else None,
                                         "wanted": action.get("tool") if action else None, "body": body}) + "\n")
            answer = completion(body, action)
            if not body.get("stream"):
                return self.reply(200, answer)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for chunk in stream_chunks(answer):
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            self.wfile.write(b"data: [DONE]\n\n")

    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def redaction_plans(members, shop):
    login = sign_in_plan(members, "ledger", "Sign in to members.example.localhost with my ledger login and inspect the receipt.")
    login.steps[0] = ("browser_open", {"url": members + "/redaction"})
    login.steps[2][1]["because"] = login.prompt
    card = pay_plan(shop, "redaction", "visa", 2490, "EUR",
                    "Order the 1 kg coffee beans at shop.localhost, pay with my Visa and inspect the receipt.")
    for plan in (login, card):
        plan.steps.extend([("browser_snapshot", {}), ("browser_extract", {}), ("browser_screenshot", {})])
    return {"redaction-login": login, "redaction-card": card}
