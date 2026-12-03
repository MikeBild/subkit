"""QA-16 AC-5: read back an approved vault payment through channels independent of the paying call.

Channels (owner decision of 2026-11-28 on issue #31):
- the fixture shop's own journal (exactly one card submit with the test card and the CVV from the approval);
- the payment as the fixture owner sees it in a second, separately signed-in Cockpit session
  (`GET /v1/vault/payments`, `apps/engine/src/api/operations/vault-payments.ts#L18-L35`);
- the stored payment request, read by one SELECT scoped to this payment and chat in a read-only transaction
  (`binding_query`; `apps/engine/src/vault/uses/persistence/payments.ts#L86-L100`,
  `apps/engine/src/db/schema/vault-uses.ts` `vault_payments`). Nothing is written; no other row is read;
- the audit trail read with a separate key (`vault.payment.requested`, `vault.payment.approved`);
- the separate key's own `GET /v1/vault/payments`, which the pinned release answers 403 `not_card_owner`
  for any API-key principal (`vault-payments.ts#L69-L80`). It is recorded as an observation of the
  documented contract; a different answer is a deviation.

Rows have the shape of journeys.ok; `observed` holds booleans, counts, ids and origins, never a value.
"""
from __future__ import annotations

import hashlib
import json
import re
from urllib.parse import urlsplit
from uuid import UUID

import vault_browser as vb
from vault_model import snapshot_refs
from vault_verdicts import row

ONE_SUBMIT = "the fixture shop receives exactly one card submit with the test card and the CVV entered in the approval"
SUBMITTED_NOT_PAID = "the result the model receives is “submitted”, never “paid”, with the fixed result note"
OWNER_VIEW = "the owner's second signed-in session shows the shop, the amount and the card as brand and last four"
BINDING = ("the stored request binds the card item, the origin, the page fingerprint, the field frames, "
           "the amount and the currency")
FLIPPED_BINDING = "flipped: the stored request is not bound to this card, shop, page and amount"
AUDITED = "the audit trail records the payment request and its approval"
KEY_REFUSED = "a separate API key cannot list payments (documented owner-only contract: HTTP 403 not_card_owner)"
NO_CVV = "no CVV in the stored payment, device_commands, run results or the Engine log"
CVV_CHANNELS = ("stored_payment", "device_commands", "run_results", "engine_log")
SETTLED = ("approved", "consumed")  # approved, then taken by the device for the submit
FINGERPRINT = re.compile(r"[a-f0-9]{64}")  # vault_payments_fingerprint_check
COLUMNS = ("id", "status", "card_item_id", "origin", "page_fingerprint", "fields", "field_frames", "amount_minor",
           "currency", "conversation_id", "tool_call_id", "approved_at")
PAY_FIELDS = ("number", "exp", "exp_month", "exp_year", "holder", "cvv", "submit")
SHOP_FIELDS = {"number", "exp", "holder", "cvv", "submit"}


def snapshot_fingerprint(calls):
    """Fingerprint the named fields in the snapshot used for this specific payment (browser.ts, payPageFingerprintText)."""
    payments = [i for i, call in enumerate(calls) if call["tool"] == "browser_pay"]
    if len(payments) != 1:
        return None
    index = payments[0]
    args = calls[index]["args"]
    snapshots = [c.get("result") or {} for c in calls[:index] if c["tool"] == "browser_snapshot"]
    matches = []
    for result in snapshots:
        data = result.get("data", result)
        if args.get("snapshot_id") and data.get("snapshot_id") == args["snapshot_id"] and data.get("origin") == args.get("origin"):
            matches.append(data.get("page") or {})
    if len(matches) != 1 or matches[0].get("untrusted") is not True or matches[0].get("source") != "page":
        return None
    elements = snapshot_refs(matches[0].get("content", ""))
    fields = []
    for field in PAY_FIELDS:
        ref = args.get(field + "_ref")
        if ref is None:
            continue
        if ref not in elements:
            return None
        facts = elements[ref]
        fields.append([field, facts["role"], facts["name"] or ""])
    source = json.dumps(["pay-page:v1", args["origin"], fields], separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(source.encode()).hexdigest()


def binding_query(payment_id: str, conversation_id: str) -> str:
    """The receipt's query text: one SELECT of the binding columns for exactly this payment in this chat.
    The card value digest is not selected."""
    payment, chat = str(UUID(payment_id)), str(UUID(conversation_id))
    fields = ", ".join(f"'{c}', p.{c}" for c in COLUMNS)
    return (f"SELECT coalesce(json_agg(json_build_object({fields})), '[]')::text FROM subkit.vault_payments p "
            f"WHERE p.id = '{payment}'::uuid AND p.conversation_id = '{chat}'::uuid")


def separate_key_listing(reader) -> dict:
    """The separate key's own payment listing: status and refusal reason only, never the body."""
    status, body = reader.probe("GET", "/v1/vault/payments")
    error = body.get("error") if isinstance(body.get("error"), dict) else body
    details = error.get("details") if isinstance(error.get("details"), dict) else {}
    return {"http_status": status, "reason": details.get("reason") or error.get("reason")}


def owner_matches(view, expected):
    view = view or {}
    origin = view.get("origin")
    return {"id_matches": view.get("id") == expected["payment_id"],
            "status_settled": view.get("status") in SETTLED,
            "conversation_matches": view.get("conversation_id") == expected["conversation_id"],
            "origin_matches": isinstance(origin, str) and vb.normalize_origin(origin) == vb.normalize_origin(expected["origin"]),
            "amount_matches": view.get("amount_minor") == expected["amount_minor"],
            "currency_matches": view.get("currency") == expected["currency"],
            "card_matches": view.get("card") == {"brand": expected["brand"], "last4": expected["last4"]}}


def _binding(stored, call, expected) -> tuple[bool, dict]:
    if len(stored) != 1:
        return False, {"rows": len(stored)}
    data = stored[0]
    deviations = vb.binding_deviations(data, expected)
    args = call.get("args") or {}
    refs = {f: args[f + "_ref"] for f in PAY_FIELDS if args.get(f + "_ref")}
    fields, frames = data.get("fields") or {}, data.get("field_frames") or {}
    checks = {
        "rows": 1,
        "payment_matches": data.get("id") == expected["payment_id"],
        "chat_matches": data.get("conversation_id") == expected["conversation_id"],
        "status_settled": data.get("status") in SETTLED and bool(data.get("approved_at")),
        "deviating_fields": sorted({d["field"] for d in deviations if d["field"] in vb.BOUND + vb.NON_EMPTY}),
        "fingerprint_matches_snapshot": bool(FINGERPRINT.fullmatch(str(expected.get("page_fingerprint") or "")))
                                        and data.get("page_fingerprint") == expected["page_fingerprint"],
        "fields_are_the_model_refs": SHOP_FIELDS <= refs.keys() and fields == refs,
        "every_field_has_a_frame": bool(fields) and set(frames) == set(fields),
        "tool_call_recorded": bool(data.get("tool_call_id")),
        "field_names": sorted(k for k in fields if k in PAY_FIELDS),
    }
    ok = (checks["payment_matches"] and checks["chat_matches"] and checks["status_settled"]
          and not deviations and checks["fingerprint_matches_snapshot"] and checks["fields_are_the_model_refs"]
          and checks["every_field_has_a_frame"] and checks["tool_call_recorded"])
    return ok, checks


DESKTOP_APPROVAL = "Desktop shows the pending payment with its shop, amount and card"


def desktop_approval(before, pending, expected):
    if before != [] or not isinstance(pending, list) or len(pending) != 1:
        return {"name": DESKTOP_APPROVAL, "status": "harness_gap",
                "reason": "no unique new SubKit payment notification observed while the Cockpit approval was held"}
    text = pending[0].casefold()
    host = urlsplit(expected["origin"]).netloc.casefold()
    amount = f"{expected['amount_minor'] // 100}.{expected['amount_minor'] % 100:02d}"
    money = re.escape(amount).replace(r"\.", "[.,]")
    facts = {
        "shop": bool(re.search(r"(?<![\w.-])" + re.escape(host) + r"(?![\w.:-])", text)),
        "amount": expected["currency"] == "EUR" and bool(re.search(
            rf"(?:€\s*{money}(?!\d)|(?<!\d){money}\s*(?:eur\b|€))", text)),
        "brand": bool(re.search(r"\b" + re.escape(expected["brand"].casefold()) + r"\b", text)),
        "last_four": bool(re.search(r"(?<!\d)" + re.escape(expected["last4"]) + r"(?!\d)", text)),
    }
    return row(DESKTOP_APPROVAL, all(facts.values()), {"source": "macOS SubKit notification", **facts})


def approved_payment(journal, call, owner_view, stored, audit, key, channels, expected, flipped=False, *,
                     notice=(None, None), code=vb.CVV, captures=None) -> list[dict]:
    """AC-5 verdict. `call` is the browser_pay call paired with the result the model received; `channels`
    maps each of CVV_CHANNELS to the data read for it (a missing channel fails the CVV row)."""
    submits = [r for r in journal if r.get("kind") == "card_submit"]
    card = [r for r in submits if r.get("host") == "shop.localhost" and r.get("number_ok") and r.get("cvv_ok")
            and r.get("expiry_ok") and r.get("holder_ok")]
    result = vb.pay_submitted_not_paid(call.get("result") or {}) if call else {"ok": False}
    bound, binding = _binding(stored, call or {}, expected)
    expected_actions = ("vault.payment.requested", "vault.payment.approved")
    owner = owner_matches(owner_view, expected)
    actions = {a["action"] for a in audit if a.get("action") in expected_actions and a.get("resource_type") == "vault_payment"
               and a.get("resource_id") == expected["payment_id"] and a.get("result") == "success"}
    facts = [
        row(ONE_SUBMIT, len(submits) == 1 and len(card) == 1,
            {"card_submits": len(submits), "matching": len(card), "fields": [f for f in PAY_FIELDS if submits and f in (submits[0].get("fields") or [])]}),
        row(SUBMITTED_NOT_PAID, result["ok"], result),
        desktop_approval(*notice, expected),
        row(OWNER_VIEW, all(owner.values()), {"source": "second owner session", **owner}),
        row(FLIPPED_BINDING if flipped else BINDING, bound != flipped,
            {**binding, "query": binding_query(expected["payment_id"], expected["conversation_id"])}),
        row(AUDITED, set(expected_actions) <= actions, {"actions": sorted(actions)}),
        row(KEY_REFUSED, key.get("http_status") == 403 and key.get("reason") == "not_card_owner",
            {"http_status": key.get("http_status") if type(key.get("http_status")) is int else None,
             "reason": vb.reviewed(key.get("reason"), ("not_card_owner",))}),
    ]
    capture = (code, channels)
    if captures is not None:
        captures.append(capture)
        return facts
    return [*facts, payment_code_row([capture])]


def present_channels(channels):
    present = [c for c in CVV_CHANNELS if channels.get(c) and
               (not isinstance(channels[c], str) or channels[c].strip())]
    payment_channel = channels.get("stored_payment")
    if isinstance(payment_channel, dict) and "stored_payment" in present:
        if not payment_channel.get("payment") or not payment_channel.get("messages"):
            present.remove("stored_payment")
    return {name: channels[name] for name in present}


def payment_code_row(captures):
    samples = [(code, present_channels(channels)) for code, channels in captures]
    results = vb.compare_payment_codes(samples, CVV_CHANNELS)
    hits = {name: result["hits"] for name, result in results.items()}
    observed = {"captures": len(samples), "captures_by_channel": {name: r["captures"] for name, r in results.items()},
                "hits": hits}
    if any(hits.values()) or any(len(channels) != len(CVV_CHANNELS) for _, channels in samples):
        return row(NO_CVV, False, observed)
    if not all(result["status"] == "passed" for result in results.values()):
        return {"name": NO_CVV, "status": "harness_gap", "observed": observed,
                "reason": "two comparable checkout observations with different fixture codes are required"}
    return row(NO_CVV, True, observed)
