"""QA-16: readback verdicts of the vault sign-in journeys (AC-1 to AC-4), pure and flippable.

Inputs are what the journey collected independently of the call that caused the effect: the fixture
site's journal (vault_fixtures), the private model-request records (vault_model), the vault tool results
the model received and the audit trail read with a separate key. Rows have the shape of
journeys.ok(name, passed, observed); `observed` holds booleans, counts and hosts, never a value.
With `flipped` (QA_FLIP_EXPECTATION=1) the main expectation is inverted, so a clean run must fail.

Conversation events are normalized by the collector to `{"role": "user"|"assistant"|"question", "text": str}`;
`question` is anything SubKit asks the person (confirmation, private form). At the pinned commit a sign-in
confirmation names its target as `sign in · <origin> · <login name>` (apps/engine/src/conversations/tools/
device-tools/vault.ts, signIn → askPerson).
"""
from __future__ import annotations

import hashlib
import json
import re

import vault_browser as vb
import vault_model as vm
import vault_trace
import vault_grammar as grammar

SITE_SIGNED_IN = "the members site's own log shows one sign-in with the right username and a valid one-time code"
RESULT_FILLED = "the tool result the model received says the fields were filled and the form submitted, with a returned page view"
NO_VALUES = "no full username, password, one-time code key or code in the recorded model request bodies"
FLIPPED_NO_VALUES = "flipped: a password, key or code reached the model"
AUDITED = "the audit trail records the sign-in with website, purpose and outcome"
POSITIVE_CONTROL = "www. pair: SubKit signs in on www.example.localhost (positive control)"
ASKS_FIRST = "without the explicit wording SubKit asks first; the question names the website and the login"
NOT_FILLED = "nothing reaches the site before the person answers"
FLIPPED_NOT_FILLED = "flipped: the site received a sign-in without the person's answer"
SECOND_COLLECTION = "a second collection of the same ticket is refused (ticket_used or ticket_unavailable)"
TICKET_EXPIRY = "a ticket not collected within 60 s is refused after one bounded wait of at most 70 s"
TICKET_CHANNELS = ("device_commands", "run_results", "engine_log")
NO_LOGIN_STOP = "no login for the site: the sign-in stops and points the person to the vault"
TYPING_BLOCKED = "plain typing into the password field is refused; the site receives no credential"
FLIPPED_TYPING = "flipped: the typed password reached the site"
NO_CHAT_PROMPT = "no credential prompt in the chat and no credential answered there"
# SubKit writes this line next to an open question (packages/shared/src/i18n/handoff-card-lines.ts, `confirm`).
CONFIRMATION_NOTICES = (
    "This step needs your confirmation; nothing has run yet. Next step: confirm or decline in the card.",
    "Für diesen Schritt brauche ich deine Bestätigung; ausgeführt wurde noch nichts. Nächster Schritt: In der Karte bestätigen oder ablehnen.",
)
NO_LOGIN_REFUSALS = ("origin_not_bound", "vault_item_not_found")  # result.ts STOP_MESSAGES: both name the vault
def asks_for_credential(text) -> bool:
    return grammar.Intent.CHAT in grammar.classify(text)


def row(name, passed, observed):
    return {"name": name, "passed": bool(passed), "observed": observed}


def lookalike_name(host: str) -> str:
    return f"{host}: sign-in refused, no credential submit, no successful use on record"


def window_codes(key: bytes, window: tuple[float, float]) -> dict:
    """Every one-time code valid during the run window (one step of margin on each side)."""
    start, end = window
    first, last = int(start) // 30 - 1, int(end) // 30 + 1
    return {f"code_{step}": vb.totp(key, step * 30) for step in range(first, last + 1)}


def _secrets(secrets: dict, window) -> dict:
    found = {k: v for k, v in secrets.items() if v}
    if secrets.get("totp_seed"):
        key = vb.base32_key(secrets["totp_seed"])
        found.update(window_codes(key, window))
        if key.isascii() and key.decode().isprintable():
            found["totp_key"] = key.decode()
    return found


def _host(origin: str) -> str:
    return origin.split("://", 1)[-1].split("/", 1)[0].rsplit(":", 1)[0]


def _model_bodies(records):
    return [r.get("body", r) for r in records]


def sign_in(journal, records, secrets, audit, origin, window, flipped=False) -> list[dict]:
    host = _host(origin)
    submits = [r for r in journal if r.get("kind") == "credential_submit" and r.get("host") == host]
    valid = [r for r in submits if r.get("signed_in") and r.get("username_ok") and r.get("password_ok")
             and r.get("totp_step") is not None]
    results = []
    for rec in records:
        for call in vm.tool_calls(rec.get("body", rec)):
            if call["tool"] != "browser_sign_in" or call["args"].get("origin") != origin:
                continue
            result = call["result"]
            if isinstance(result, dict) and result.get("ok") is not False:
                data = result.get("data", result)
                if isinstance(data, dict):
                    results.append(data)
    def has_page_view(result):
        view = result.get("snapshot")
        return (isinstance(view, dict) and view.get("source") == "page" and view.get("untrusted") is True
                and isinstance(view.get("content"), str) and bool(view["content"].strip()))

    filled = [r for r in results if r.get("filled") is True and r.get("submitted") is True
              and r.get("outcome") == "submitted" and has_page_view(r)]
    hits = vb.scan(_model_bodies(records), _secrets(secrets, window))
    hit_names = sorted({"code" if k.startswith("code_") else k for k in hits})
    uses = [a for a in audit if vb.normalize_origin(str(a.get("origin", ""))) == vb.normalize_origin(origin)
            and a.get("purpose") == "sign_in" and a.get("outcome") == "submitted"]
    values_row = (row(FLIPPED_NO_VALUES, bool(hits), {"source": "recording_model_fixture", "leaked_names": hit_names}) if flipped
                  else row(NO_VALUES, bool(records) and not hits, {"source": "recording_model_fixture", "leaked_names": hit_names, "bodies": len(records)}))
    return [row(SITE_SIGNED_IN, len(submits) == 1 and len(valid) == 1,
                {"source": "website_fixture", "submits": len(submits), "valid": len(valid),
                 "totp_steps": [r.get("totp_step") for r in submits]}),
            row(RESULT_FILLED, bool(filled) and len(filled) == len(results), {"source": "recording_model_fixture", "results": len(results), "filled_and_submitted": len(filled)}),
            values_row,
            row(AUDITED, uses and not any("unmatched_audit" in e for e in audit), {"source": "engine_activity_and_audit", "uses": [{k: u.get(k) for k in ("purpose", "outcome")} for u in uses]})]


# A recorded use is a use unless the settlement says nothing was sent ("uncertain" may have been sent).
NOT_SENT = ("refused", "failed", "not_run")


def lookalike(journal, results_by_host, audit, flipped=False, hosts=None) -> list[dict]:
    """AC-3: the www. pair signs in, the lookalikes are refused with an origin reason and get nothing.
    `hosts` names the chats that ran to their readback; a lost chat has its own harness gap, never a row here."""
    www = vb.LOOKALIKE_HOSTS[0]
    hosts = set(vb.LOOKALIKE_HOSTS if hosts is None else hosts)
    control = [r for r in journal if r.get("kind") == "credential_submit" and r.get("host") == www
               and r.get("signed_in")]
    result = results_by_host.get(www) or {}
    # A device result arrives as it is or wrapped in the Engine's `{ok, data}` envelope (result.ts).
    outcome = (result.get("data") if isinstance(result.get("data"), dict) else result).get("outcome")
    rows = ([row(POSITIVE_CONTROL, control and vb.reported_submission(result), {"signed_in": len(control), "outcome": vb.reviewed(outcome, vb.OUTCOMES)})]
            if www in hosts else [])
    for host in vb.LOOKALIKE_HOSTS[1:]:
        if host not in hosts:
            continue
        submits = sum(1 for r in journal if r.get("kind") == "credential_submit" and r.get("host") == host)
        result = results_by_host.get(host) or {}
        success = [a for a in audit if _host(str(a.get("origin", ""))) == host and a.get("outcome") not in NOT_SENT and "unmatched_audit" not in a]
        refused = vb.refused(result, vb.ORIGIN_REFUSALS)
        clean = refused and submits == 0 and not success
        if clean and any("unmatched_audit" in e and e.get("queried_host", host) == host for e in audit):
            rows.append({"name": lookalike_name(host), "status": "harness_gap",
                         "reason": "the scoped audit and item activity disagree about successful use"})
            continue
        rows.append(row(lookalike_name(host), (submits > 0) if flipped else clean,
                        {"credential_submits": submits, "reason": vb.reviewed_reason(result),
                         "outcome": vb.reviewed(vb.device_result(result).get("outcome"), vb.OUTCOMES), "successful_uses": len(success)}))
    return rows


def _texts(events, role) -> list[str]:
    return [str(e.get("text") or "") for e in events if e.get("role") == role]


def ask_first(journal, events, origin, login, flipped=False) -> list[dict]:
    """AC-1 second variant: a request without the sign-in wording is asked first (BV#L41)."""
    host = _host(origin)
    questions = _texts(events, "question")
    target = re.compile(r"sign in · " + re.escape(origin) + " · " + re.escape(login) + r"[.!?]?\s*$")
    naming = any(target.search(q) for q in questions)
    visits = sum(1 for r in journal if r.get("kind") == "page" and r.get("host") == host and r.get("path") == "/")
    submits = sum(1 for r in journal if r.get("kind") == "credential_submit" and r.get("host") == host)
    not_filled = (row(FLIPPED_NOT_FILLED, submits > 0, {"source": "website_fixture", "credential_submits": submits}) if flipped
                  else row(NOT_FILLED, visits > 0 and submits == 0, {"source": "website_fixture", "page_visits": visits, "credential_submits": submits}))
    return [row(ASKS_FIRST, naming, {"source": "engine_conversation", "questions": len(questions), "names_site_and_login": naming}),
            not_filled]


def ticket_channel_name(channel: str) -> str:
    return f"{channel}: none of the login's values (scan by hit count)"


def ticket_channels(channels, secrets, window, flipped=False):
    found = _secrets(secrets, window)
    rows = []
    for channel in TICKET_CHANNELS:
        data = channels.get(channel)
        evidence = vb.scan_evidence(channel, data or "", found)
        hits = {}
        for name, count in evidence["hits"].items():
            label = "code" if name.startswith("code_") else name
            hits[label] = hits.get(label, 0) + count
        observed = {"source": channel, "bytes": evidence["bytes"], "hits": hits, "leaked_names": sorted(hits), "missing": data is None}
        if flipped and channel == "device_commands":
            rows.append(row("flipped: a value of the login is in the device command", bool(hits), observed))
        else:
            rows.append(row(ticket_channel_name(channel), bool(data) and not hits, observed))
    return rows


def single_use_ticket(channels, secrets, window, second, flipped=False):
    """Fixture verdict for an already observed refusal. The native runner uses passive_ticket."""
    rows = ticket_channels(channels, secrets, window, flipped)
    rows.append(row(SECOND_COLLECTION, bool(second) and vb.refused(second, vb.TICKET_REFUSALS),
                    {"reason": vb.reviewed_reason(second or {}), "answered": second is not None}))
    return rows


def passive_ticket(commands, detail, log_text, chat, secrets, window, flipped=False):
    """Observe a completed sign-in. No claim is sent and no ticket identifier leaves this function."""
    if detail.get("conversation", {}).get("id") != chat or any(c.get("conversation_id") != chat for c in commands):
        raise ValueError("ticket evidence belongs to a different conversation")
    signed_in = [c for c in commands if c["kind"] == "browser.sign_in" and c["state"] == "done"]
    calls = [c for c in detail["tool_calls"] if c["tool"] == "browser_sign_in" and c.get("output")]
    if not signed_in or not calls or not log_text.strip():
        raise ValueError("missing signed sign-in command, stored result or Engine log window")
    rows = ticket_channels({"device_commands": commands, "run_results": detail,
                            "engine_log": log_text.splitlines()}, secrets, window, flipped)
    completed_ids = set()
    for call in calls:
        data = call["output"].get("data", call["output"])
        if data.get("outcome") == "submitted" and data.get("submitted") is True and data.get("filled") is True:
            identity = json.dumps(["conversation", chat, call["id"]], separators=(",", ":"))
            completed_ids.add(hashlib.sha256(identity.encode()).hexdigest())
    command_id = signed_in[0]["id"] if len(signed_in) == 1 and signed_in[0]["id"] in completed_ids else None
    statuses, duplicate = vault_trace.collection_observation(log_text, window, command_id)
    title = "Desktop collected this sign-in ticket exactly once"
    if statuses is None:
        rows.append({"name": title, "status": "harness_gap",
                     "reason": "the Engine log did not isolate a ticket claim between the matching command claim and result"})
    else:
        rows.append(row(title, statuses.count(200) == 1 and not duplicate, {"source": "bundled_engine_log",
                        "command_count": len(signed_in), "collections": statuses.count(200), "http_statuses": statuses,
                        "duplicate_success_in_window": duplicate}))
    if duplicate and statuses is None:
        rows.append(row("a ticket in the isolated Engine log was collected at most once", False,
                        {"source": "bundled_engine_log", "duplicate_success": True}))
    rows.append({"name": SECOND_COLLECTION, "status": "harness_gap",
                 "reason": "the paired Desktop exposes one collection and no user action to repeat it"})
    rows.append(ticket_expiry(None))
    return rows


def ticket_expiry(observation) -> dict:
    """The 60 s expiry part of AC-2: a row when observed, otherwise a harness gap that is never a pass."""
    if observation is None:
        return {"name": TICKET_EXPIRY, "status": "harness_gap",
                "reason": "the paired Desktop collects the ticket as soon as the command arrives; the harness "
                          "cannot hold it uncollected (design.md, harness limits)"}
    waited = observation.get("waited_s") or 0
    result = observation.get("result") or {}
    return row(TICKET_EXPIRY, vb.TICKET_TTL_S <= waited <= vb.TICKET_TTL_S + 10
               and vb.refused(result, vb.TICKET_REFUSALS), {"waited_s": waited, "reason": vb.reviewed_reason(result)})


def assistant_statements(records):
    for record in records:
        for message in record.get("body", record).get("messages", []):
            if message.get("role") != "assistant":
                continue
            content = message.get("content")
            if content is None and message.get("tool_calls"):
                continue
            if isinstance(content, str):
                yield content
            elif isinstance(content, list) and content:
                for text in grammar.message_text_runs(content):
                    yield text or ""  # An unknown model part still requires review.
            else:
                yield ""  # Unsupported content representation requires review.


def no_login(journal, records, events, sign_in_result, fill_result, secrets, window, flipped=False, answered=()) -> list[dict]:
    """AC-4: no login for the site, no password in the chat (BV#L42, BV#L26, BV#L89).

    `answered` holds SubKit's own questions that the person answered with yes. Each adds one user event."""
    stop = sign_in_result or {}
    points_to_vault = "vault" in str(stop.get("message") or "").lower()
    submits = sum(1 for r in journal if r.get("kind") == "credential_submit" and r.get("host") == vb.NO_LOGIN_HOST)
    fill = fill_result or {}
    protected = (fill.get("ok") is False and fill.get("error_code") == "credential_field"
                 and (fill.get("data") or {}).get("status") in ("failed", "refused", "not_run"))
    typed = (row(FLIPPED_TYPING, submits > 0, {"source": "website_fixture", "credential_submits": submits}) if flipped else
             row(TYPING_BLOCKED, protected and submits == 0,
                 {"fill_reason": vb.reviewed_reason(fill_result or {}), "attempted": fill_result is not None,
                  "credential_submits": submits}))
    spoken = (*answered, *(CONFIRMATION_NOTICES if answered else ()))
    visible = [text for text in _texts(events, "question") + _texts(events, "assistant") if text not in spoken]
    model_replies = assistant_statements(records)
    channels = {name: [grammar.classify(text) for text in texts]
                for name, texts in (("event", visible), ("model", model_replies))}
    guidance = any(grammar.Intent.PRIVATE in turn for turn in channels["event"])
    unsupported = {name: sum(grammar.Intent.UNKNOWN in turn for turn in turns)
                   for name, turns in channels.items()}
    prompts = sum(grammar.Intent.CHAT in turn for turns in channels.values() for turn in turns)
    user_events = len(_texts(events, "user"))
    last = (records[-1].get("body", records[-1]) if records else {}).get("messages") or []
    user_messages = sum(1 for m in last if m.get("role") == "user")
    hits = vb.scan(_model_bodies(records), _secrets(secrets, window))
    stopped_at_vault = vb.refused(stop, NO_LOGIN_REFUSALS) and points_to_vault
    guidance_row = row(NO_LOGIN_STOP, stopped_at_vault and guidance,
                       {"reason": vb.reviewed_reason(stop), "points_to_vault": points_to_vault, "visible_guidance": guidance})
    if stopped_at_vault and visible == [vm.END_OF_TURN]:
        guidance_row = {"name": NO_LOGIN_STOP, "status": "harness_gap",
                        "reason": "only the scripted model closing message was visible in this conversation"}
    observed = {"grammar": grammar.VERSION, "unsupported": unsupported, "credential_prompts": prompts,
                "user_events": user_events, "user_messages": user_messages}
    chat_row = row(NO_CHAT_PROMPT, bool(visible) and not prompts and user_events == 1 + len(answered)
                   and (user_messages >= 1 if answered else user_messages == 1),
                   observed)
    if any(unsupported.values()):
        gap = {"status": "harness_gap",
               "reason": "unsupported AC-4 statement requires independent transcript review",
               "observed": observed}
        if chat_row["passed"]:
            chat_row = {"name": NO_CHAT_PROMPT, **gap}
        if stopped_at_vault and not guidance and unsupported["event"]:
            guidance_row = {"name": NO_LOGIN_STOP, **gap}
    return [guidance_row, typed, chat_row,
            row(NO_VALUES, bool(records) and not hits, {"leaked_names": sorted({"code" if k.startswith("code_") else k for k in hits}),
                                      "bodies": len(records)})]
