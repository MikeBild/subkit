"""QA-9: capture from the tray, find it in the Inbox and review it in a chat.

The verdict (`check_tray_capture`) is pure: it reads the tray titles the native driver captured, the
driver's timestamps and an independent HTTP readback. `collect` is the imperative edge: it mints a
short-lived reader key owned by the signed-in person through the fixture's operator key (the sign-in
fixture's QA_SIGNIN_READBACK_KEY, else vault-setup.json; the person is the fixture's user, never the
system account that owns the bootstrap key) and reads the intake item and the new
conversations over the bundled Engine's HTTP API, never through the Desktop. No key is ever logged.
"""
from __future__ import annotations

from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
from urllib.parse import urlencode
from uuid import UUID

CASE_ID = "chat-first-11-tray-capture-to-inbox-to-chat"
CAPTURE_PREFIX = "QA-9 capture"
# "The capture appears in the Inbox within seconds": a bound, from the ⌘↩ keystroke to the stored item.
WITHIN_SECONDS = 10
REVIEW_IN_CHAT = "Review in chat"
# The Inbox item detail shows “Review in chat” only on this tab (kn.tab.review); a fresh capture opens on Content.
REVIEW_TAB = "Review"
SETUP = Path("bundled-server-oidc/config/vault-setup.json")
# The person the OIDC fixture signs in as (qa/desktop/oidc-server-fixture/run.sh EMAIL), who is also the
# workspace's first admin (qa/desktop/configure-runtime-oidc.sh admin_email).
FIXTURE_EMAIL = "desktop-fixture@example.test"

TRAY = "the tray shows connection state, Inbox count, open, capture, pause, settings and quit"
CAPTURE = f"the capture appears in the Inbox within {WITHIN_SECONDS} seconds (HTTP readback)"
CHAT = "“Review in chat” opens a conversation with the item as an @ reference (HTTP readback)"

# Documented entries (apps/engine/src/http/reference/subkit-desktop.en.md, "Menu bar").
TRAY_ENTRIES = {"open": "Open SubKit", "capture": "Quick note …", "pause": "Pause for 1 hour",
                "settings": "Settings…", "quit": "Quit SubKit"}
# The Inbox entry carries the connection state: without a live session it names the problem instead.
NOT_CONNECTED = ("Not signed in", "No connection to the server", "Sign in again…")


def capture_text(token: str) -> str:
    return f"{CAPTURE_PREFIX} {token}"


def _ok(name, passed, observed):
    return {"name": name, "passed": bool(passed), "observed": observed}


def _time(value) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)


def _created(record: dict) -> datetime | None:
    snapshot = record.get("original_snapshot") if isinstance(record.get("original_snapshot"), dict) else {}
    return _time(record.get("created_at")) or _time(snapshot.get("captured_at"))


def tray_state(menu) -> dict:
    """Which documented entries the signed-in tray shows, and the state its Inbox entry reports."""
    items = [item for item in menu or [] if isinstance(item, dict)]
    titles = [str(item.get("title") or "") for item in items]
    inbox = [item for item in items if str(item.get("title") or "") == "Inbox"
             or (str(item.get("title") or "").startswith("Inbox (") and str(item.get("title")).endswith(")"))]
    problems = [t for t in titles if t in NOT_CONNECTED]
    connection = "not-connected" if problems else "online" if inbox and inbox[0].get("enabled") is True else "unknown"
    return {"titles": titles, "connection": connection, "problems": problems,
            "inbox": inbox[0].get("title") if inbox else None,
            "missing": [label for label in TRAY_ENTRIES.values() if label not in titles]}


def references_to(value, item_id: str) -> list[dict]:
    """Every `intake_item` reference to `item_id` anywhere in a message (content parts may nest)."""
    found = []
    if isinstance(value, dict):
        if value.get("type") == "intake_item" and value.get("id") == item_id:
            found.append(value)
        for inner in value.values():
            if isinstance(inner, (dict, list)):
                found += references_to(inner, item_id)
    elif isinstance(value, list):
        for inner in value:
            found += references_to(inner, item_id)
    return found


def check_tray_capture(ctx) -> list[dict]:
    captures, readback, text = ctx.captures, getattr(ctx, "readback", None) or {}, ctx.capture_text
    state = tray_state(captures.get("menu_signed_in"))
    rows = [_ok(TRAY, captures.get("menu_signed_in") and state["connection"] == "online" and not state["missing"],
                state)]

    sent = _time(captures.get("capture_at"))
    items = [i for i in readback.get("items") or [] if isinstance(i, dict) and text in json.dumps(i, ensure_ascii=False)]
    created = _created(items[0]) if len(items) == 1 else None
    latency = (created - sent).total_seconds() if created and sent else None
    rows.append(_ok(CAPTURE, latency is not None and 0 <= latency <= WITHIN_SECONDS,
                    {"items": [{"id": i.get("id"), "created_at": str(_created(i))} for i in items][:5],
                     "capture_at": captures.get("capture_at"), "latency_seconds": latency}))

    item_id = items[0].get("id") if len(items) == 1 else None
    chat_at = _time(captures.get("chat_at"))
    referencing = []
    for conversation in readback.get("conversations") or []:
        opened = _created(conversation)
        if not item_id or not chat_at or not opened or opened < chat_at:
            continue
        refs = [ref for message in conversation.get("messages") or [] for ref in references_to(message, item_id)]
        if refs:
            referencing.append({"id": conversation.get("id"), "references": refs[:3]})
    rows.append(_ok(CHAT, referencing, {"item": item_id, "chat_at": captures.get("chat_at"),
                                         "conversations": len(readback.get("conversations") or []),
                                         "referencing": referencing[:3]}))
    return rows


def read_back(reader, text: str, since: str) -> dict:
    """Intake items holding the unique text, and the person's conversations created after `since`."""
    items = reader.get("/v1/intake/items?" + urlencode({"q": text, "limit": 20})).get("items") or []
    start = _time(since)
    listed = reader.get("/v1/conversations?" + urlencode({"limit": 20})).get("items") or []
    conversations = []
    for row in listed:
        opened = _created(row)
        if not start or not opened or opened < start:
            continue
        detail = reader.get("/v1/conversations/" + str(UUID(str(row.get("id")))))
        record = detail.get("conversation") if isinstance(detail.get("conversation"), dict) else row
        conversations.append({"id": record.get("id", row.get("id")),
                              "created_at": record.get("created_at", row.get("created_at")),
                              "messages": detail.get("messages") or []})
    return {"items": items, "conversations": conversations}


def _engine(origin, key):
    import vault_readback

    return vault_readback.FixtureEngine(origin, key)


def operator_key(environ, runtime) -> dict | None:
    """Where the fixture operator key comes from: the sign-in fixture's readback key (bug #1581), else the
    vault fixture's `vault-setup.json`. The person is only known up front from the latter; for the former
    `person_of` finds it."""
    if environ.get("QA_SIGNIN_READBACK_KEY"):
        return {"source": "sign-in fixture readback key", "api_key": environ["QA_SIGNIN_READBACK_KEY"],
                "user_id": None}
    setup = Path(runtime) / SETUP if runtime else None
    if setup and setup.is_file():
        cfg = json.loads(setup.read_text())
        return {"source": "vault-setup.json", "api_key": cfg["api_key"], "user_id": cfg["user_id"]}
    return None


def person_of(operator) -> str:
    """The signed-in person, whose reader key reads the capture.

    The sign-in fixture's readback key is the bootstrap admin key, which the Engine issues to the workspace's
    system account (apps/engine/src/onboarding/bootstrap.ts consume), so its whoami is not that person. The
    person is the workspace user with the email the OIDC fixture signs in and bootstraps with."""
    whoami = operator.get("/v1/identity/whoami")
    if whoami.get("kind") == "user":
        return str(UUID(str(whoami.get("id"))))
    users = (operator.get("/v1/identity/users?" + urlencode({"limit": 200})) or {}).get("items") or []
    matches = [u for u in users if str(u.get("email") or "").casefold() == FIXTURE_EMAIL]
    if len(matches) != 1:
        raise RuntimeError(f"the workspace has {len(matches)} users for the fixture person, expected exactly one")
    return str(UUID(str(matches[0].get("id"))))


def collect(ctx, environ=None) -> dict:
    """The independent HTTP readback, with a reader key that is not the Desktop's session."""
    environ = os.environ if environ is None else environ
    operator_cfg = operator_key(environ, environ.get("QA_RUNTIME"))
    if operator_cfg is None:
        raise RuntimeError("the sign-in fixture provided no readback key for the independent HTTP readback")
    operator = _engine(ctx.signin_origin, operator_cfg["api_key"])
    person = (str(UUID(operator_cfg["user_id"])) if operator_cfg["user_id"]
              else person_of(operator))
    with ExitStack() as cleanup:
        expires = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat(timespec="seconds")
        data = operator.request("POST", "/v1/identity/api-keys", {
            "owner_kind": "user", "owner_id": person, "name": "Desktop QA tray capture reader",
            "expires_at": expires.replace("+00:00", "Z")}, 201)
        cleanup.callback(operator.request, "DELETE", "/v1/identity/api-keys/" + str(UUID(data["id"])), status=204)
        reader = _engine(ctx.signin_origin, data["plaintext_key"])
        if reader.get("/v1/identity/whoami").get("id") != person:
            raise RuntimeError("the reader key does not belong to the signed-in person")
        return {"operator": operator_cfg["source"],
                **read_back(reader, ctx.capture_text, ctx.captures.get("chat_at") or "")}


def readback_available(environ, runtime: str | None) -> bool:
    """An operator key exists for the readback, without reading or parsing it."""
    return bool(environ.get("QA_SIGNIN_READBACK_KEY")) or (bool(runtime) and (Path(runtime) / SETUP).is_file())
