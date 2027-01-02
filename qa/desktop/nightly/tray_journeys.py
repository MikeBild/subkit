"""Verdicts and HTTP readback for the signed-in tray journeys (QA-11).

The Desktop shows what it believes; the Engine's HTTP API says what was filed.
Both journeys read their effect back over that API with a workspace API key the
sign-in fixture provides (QA_SIGNIN_READBACK_KEY), independent of the app.
"""
from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request

ITEMS = "/v1/intake/items"
WAITING_NAME = "the menu bar shows the capture waiting while the Engine is stopped"
DELIVERED_NAME = "after reconnecting the capture is in the Inbox exactly once (HTTP readback)"
FILED_NAME = "the report is filed exactly once in the feedback Inbox (HTTP readback)"
CLIENT_NAME = "the filed report carries client_kind desktop (HTTP readback)"

# A waiting capture names the note and that it waits; a bare connection status does not count.
_SUBJECT = re.compile(r"\b(note|notes|capture|captures|notiz|notizen)\b", re.IGNORECASE)
_WAITING = re.compile(r"wait|queue|pending|not (yet )?sent|unsent|will be sent|wartet|warten|ausstehend|nicht gesendet",
                      re.IGNORECASE)


def ok(name, passed, observed):
    return {"name": name, "passed": bool(passed), "observed": observed}


def gap(name, observed):
    return {"name": name, "passed": None, "status": "harness_gap", "observed": observed}


def waiting_capture_entries(before: list[str], after: list[str]) -> list[str]:
    """Menu titles that appeared after the offline capture and name a waiting note."""
    seen = set(before)
    return [title for title in after
            if title not in seen and _SUBJECT.search(title) and _WAITING.search(title)]


def _text(row: dict) -> str:
    snapshot = row.get("original_snapshot") or {}
    return "\n".join(str(part) for part in (row.get("title"), row.get("body"), snapshot.get("body")) if part)


def _matching(items: list[dict], nonce: str) -> list[dict]:
    return [row for row in items if nonce in _text(row)]


def delivered_once(items: list[dict] | None, nonce: str) -> dict:
    if items is None:
        return gap(DELIVERED_NAME, "the Inbox could not be read over HTTP")
    matching = _matching(items, nonce)
    return ok(DELIVERED_NAME, len(matching) == 1,
              {"count": len(matching), "matching_ids": [row.get("id") for row in matching],
               "titles": [row.get("title") for row in matching]})


def feedback_filed_once(items: list[dict] | None, nonce: str) -> list[dict]:
    if items is None:
        return [gap(FILED_NAME, "the feedback Inbox could not be read over HTTP"),
                gap(CLIENT_NAME, "the feedback Inbox could not be read over HTTP")]
    matching = [row for row in _matching(items, nonce) if row.get("category") == "feedback"]
    clients = [sorted(set(re.findall(r"^- Client: (\S+)", _text(row), re.MULTILINE))) for row in matching]
    return [ok(FILED_NAME, len(matching) == 1,
               {"count": len(matching), "matching_ids": [row.get("id") for row in matching],
                "categories": sorted({row.get("category") for row in _matching(items, nonce)})}),
            ok(CLIENT_NAME, len(matching) == 1 and clients[0] == ["desktop"], {"clients": clients})]


def _get(origin: str, path: str, key: str, timeout: float) -> dict:
    request = urllib.request.Request(origin.rstrip("/") + path, headers={
        "authorization": "Bearer " + key, "accept": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def intake_items(origin: str, key: str, category: str | None = None, timeout: float = 15) -> list[dict] | None:
    """Every Inbox item of the first page, reopened one by one so the stored body is part of the readback."""
    query = {"limit": "100", **({"category": category} if category else {})}
    try:
        listing = _get(origin, f"{ITEMS}?{urllib.parse.urlencode(query)}", key, timeout)
        rows = listing.get("items") if isinstance(listing, dict) else None
        if not isinstance(rows, list):
            return None
        return [_get(origin, f"{ITEMS}/{urllib.parse.quote(str(row.get('id')), safe='')}", key, timeout)
                for row in rows if isinstance(row, dict) and row.get("id")]
    except (OSError, ValueError, urllib.error.URLError):
        return None
