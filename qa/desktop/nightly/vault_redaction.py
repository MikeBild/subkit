"""Read AC-9 evidence without exporting either the image or the scanned text."""
import hashlib
import json
import re
from urllib.parse import urlsplit
from uuid import UUID

import vault_browser as vb
from vault_trace import valid_uuid
from vault_verdicts import row


def screenshot_metadata(content):
    if isinstance(content, list):
        if len(content) != 1 or not isinstance(content[0], dict) or content[0].get("type") != "text":
            return None
        content = content[0].get("text")
    if isinstance(content, str):
        try:
            content = json.loads(content)
        except ValueError:
            return None
    if not isinstance(content, dict):
        return None
    if content.keys() == {"ok", "data"} and content["ok"] is True:
        content = content["data"]
    if not isinstance(content, dict) or content.get("shown_in_live_view") is not True:
        return None
    if content.keys() - {"shown_in_live_view", "width", "height", "redacted", "sha256"}:
        return None
    for key in ("width", "height", "redacted"):
        if key in content and (type(content[key]) is not int or content[key] < int(key != "redacted")):
            return None
    if "sha256" in content and (not isinstance(content["sha256"], str) or
                                not re.fullmatch("[0-9a-f]{64}", content["sha256"])):
        return None
    return content


def scan_row(channel, items, values):
    if not items:
        return {"name": channel + " text scan", "status": "harness_gap", "reason": "no recorded items to scan"}
    counts = {}
    for name, count in vb.scan(items, values).items():
        label = "code" if name.startswith("code_") else name
        counts[label] = counts.get(label, 0) + count
    return row(channel + " contains no vault values", not counts,
               {"source": channel, "items": len(items), "hit_counts": counts})


def carries_image(value):
    if isinstance(value, list):
        return any(carries_image(v) for v in value)
    if isinstance(value, dict):
        return (value.get("type") in ("image", "image_url", "input_image") or
                any(k in value for k in ("image_url", "image_base64")) or
                any(carries_image(v) for v in value.values()))
    return isinstance(value, str) and "data:image/" in value.lower()


TEXT_CHANNELS = ("recorded_model_requests", "stored_run_results")


def text_channels(records, detail):
    return {"recorded_model_requests": [r["body"] for r in records],
            "stored_run_results": [*detail["tool_calls"], *detail.get("messages", [])]}


def redaction_code_rows(captures):
    samples = [(code, {key: items for key, items in channels.items() if items}) for code, channels in captures]
    results = vb.compare_payment_codes(samples, TEXT_CHANNELS)
    rows = []
    for name, result in results.items():
        label = name + " contains no payment code"
        observed = {"source": name, "captures": result["captures"], "hits": result["hits"]}
        if result["status"] == "inconclusive":
            rows.append({"name": label, "status": "harness_gap", "observed": observed,
                         "reason": "two comparable checkout text observations are required"})
        else:
            rows.append(row(label, result["status"] == "passed", observed))
    return rows


def text_scans(records, detail, values, *, captures=None):
    channels = text_channels(records, detail)
    distinctive = {key: value for key, value in values.items() if key != "cvv"}
    rows = [scan_row(channel, items, distinctive) for channel, items in channels.items()]
    if values.get("cvv"):
        capture = (values["cvv"], channels)
        if captures is None:
            rows.extend(redaction_code_rows([capture]))
        else:
            captures.append(capture)
    return rows


def model_screenshot(records):
    model_ids, observations = set(), []
    image_seen = False
    for record in records:
        messages = record["body"].get("messages", [])
        image_seen |= carries_image(messages)
        ids = {c["id"] for m in messages if m["role"] == "assistant" for c in m.get("tool_calls", [])
               if c.get("function", {}).get("name") == "browser_screenshot"}
        model_ids.update(ids)
        observations.extend(screenshot_metadata(m.get("content")) for m in messages
                            if m["role"] == "tool" and m.get("tool_call_id") in ids)
    name = "the screenshot result contains Live View metadata only"
    if not observations and not image_seen:
        return {"name": name, "status": "harness_gap", "reason": "no recorded screenshot result"}, None
    first = observations[0] if observations else None
    valid = (not image_seen and len(model_ids) == 1 and first is not None
             and all(observed == first for observed in observations))
    return row(name, valid, {"source": "recording_model_fixture", "model_calls": len(model_ids),
                             "observed_results": len(observations), "image_seen": image_seen}), first if valid else None


def inspect_capture(records, detail, commands, chat, values, *, plan=None, captures=None):
    """Judge what the model received independently of correlation needed for the pixel check."""
    chat = str(UUID(chat))
    if detail["conversation"]["id"] != chat:
        raise ValueError("screenshot readback belongs to a different conversation")
    relevant = [r for r in records if plan is None or r.get("plan") == plan]
    model_row, metadata = model_screenshot(relevant)
    rows = [model_row, *text_scans(records, detail, values, captures=captures)]
    stored = [c for c in detail["tool_calls"] if c["tool"] == "browser_screenshot"]
    if len(stored) != 1 or not valid_uuid(stored[0].get("id")):
        rows.append({"name": "matched screenshot call", "status": "harness_gap",
                     "reason": "no unique stored screenshot call in this chat"})
        return rows, None
    call = stored[0]
    if metadata is not None:
        matches = screenshot_metadata(call.get("output")) == metadata
        rows.append(row("the stored screenshot result matches the model metadata", matches, {"matches": matches}))
    else:
        matches = False
    parts = ["conversation", chat, call["id"]]
    command_id = hashlib.sha256(json.dumps(parts, separators=(",", ":")).encode()).hexdigest()
    screens = [c for c in commands if c.get("kind") == "browser.screenshot" and c.get("conversation_id") == chat]
    if len(screens) != 1 or screens[0].get("id") != command_id or screens[0].get("state") != "done":
        rows.append({"name": "matched screenshot command", "status": "harness_gap",
                     "reason": "no unique completed screenshot matching the stored tool call in this chat"})
        return rows, None

    public = [c for c in detail.get("public_tool_calls", []) if c.get("id") == call["id"]
              and c.get("tool") == "browser_screenshot"]
    if matches and metadata.get("sha256") and len(public) == 1 and screenshot_metadata(public[0].get("output")) == metadata:
        return rows, {"command_id": command_id, "sha256": metadata["sha256"]}
    return rows, None


def post_submit(calls, tool, url):
    sequence = [c["tool"] for c in calls[-4:]]
    ordered = sequence == [tool, "browser_snapshot", "browser_extract", "browser_screenshot"]
    observed = {"source": "recording_model_fixture", "sequence_observed": ordered}
    if ordered:
        results = [(c.get("result") or {}) for c in calls[-4:]]
        use, snapshot, extract, _ = [r.get("data", r) for r in results]
        target = urlsplit(url)
        origin = target.scheme + "://" + target.netloc
        snapshot_page, extract_page = snapshot.get("page", {}), extract.get("page", {})
        text = extract_page.get("content", "")
        observed.update(filled=use.get("filled") is True and use.get("submitted") is True,
                        same_origin=origin == snapshot.get("origin") == extract.get("origin"),
                        snapshot_read=snapshot_page.get("source") == "page" and bool(snapshot_page.get("content")),
                        extract_read=extract_page.get("source") == "page" and extract_page.get("untrusted") is True,
                        dialog_read="Fixture submission received" in text, receipt_url_read=url + "?receipt=received" in text)
    return row("post-submit snapshot, extract, dialog and page URL reached the model",
               all(v is True for k, v in observed.items() if k != "source"), observed)


def reference_values(plan, journal, values):
    """Reconstruct only the synthetic fields the receiver verified in this leg."""
    if plan == "redaction-login":
        rows = [r for r in journal if r["kind"] == "credential_submit" and r["host"] == "members.example.localhost"]
        if len(rows) != 1 or rows[0].get("signed_in") is not True or rows[0].get("totp_counter") is None:
            raise ValueError("one verified members submit is required")
        code = vb.totp(vb.base32_key(values["totp_base32"]), 30 * rows[0]["totp_counter"])
        return {"username": values["username"], "password": values["password"], "code": code}
    rows = [r for r in journal if r["kind"] == "card_submit" and r["host"] == "shop.localhost"]
    if (plan != "redaction-card" or len(rows) != 1 or rows[0]["variant"] != "redaction" or
            not all(rows[0].get(name) is True for name in ("number_ok", "cvv_ok", "holder_ok", "expiry_ok"))):
        raise ValueError("one verified fixture card submit is required")
    return {"number": values["card_number"], "holder": values["holder"], "exp": f"12/{values['year'] % 100:02d}",
            "cvv": values["cvv"]}
