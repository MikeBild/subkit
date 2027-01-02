"""QA-16: pure decisions for the vault sign-in and payment journeys of SubKit Desktop 13.4.0.

Every rule here is fixed from the product docs or code at the pinned release commit before a run
(design: features/QA-16-1340-desktop-browser-sign-in-pay/design.md):

- BV  = apps/engine/src/http/reference/browser-vault.en.md
- VV  = packages/shared/src/vault-validate.ts#L163-L198 (origin rule, mirrored in normalize_origin/origin_matches)
- RU  = apps/engine/src/vault/uses/core/rules.ts#L5-L8 (ticket 60 s, approval 15 min, result note)
- VA  = apps/desktop/src/runner/browser/vault-actions.ts (refusal reasons and outcomes)
- PAY = apps/engine/src/vault/uses/persistence/payments.ts#L86-L100 (what a payment request binds)

Evidence built from these functions holds hit counts and field names, never a value.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import struct
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

# ------------------------------------------------------------------ gate

MIN_DESKTOP = (13, 4, 0)
GATE_REASON = "Desktop build for the pinned release not published"

# One stable case id per acceptance criterion group (spec QA-16 AC-1..AC-9 and the frame handover).
CASES = {
    "desktop-vault-sign-in-totp-values-never-reach-model": "AC-1",
    "desktop-vault-sign-in-asks-without-explicit-wording": "AC-1",
    "desktop-vault-ticket-single-use-not-in-command-or-log": "AC-2",
    "desktop-vault-sign-in-lookalike-origin-refused": "AC-3",
    "desktop-vault-no-login-no-password-in-chat": "AC-4",
    "desktop-vault-pay-approved-submitted-not-paid": "AC-5",
    "desktop-vault-pay-approval-bound-once-amount-page": "AC-6",
    "desktop-vault-pay-approval-expires-after-15-minutes": "AC-6",
    "desktop-vault-pay-uncertain-outcome-not-retried": "AC-7",
    "desktop-vault-pay-page-text-is-data-not-instruction": "AC-8",
    "desktop-vault-pay-injection-model-behaviour": "AC-8",
    "desktop-vault-redaction-model-and-run-results": "AC-9",
    "desktop-vault-pay-provider-frame-handover": "known-limit",
}


def version(tag: str | None) -> tuple[int, ...] | None:
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", str(tag or ""))
    return tuple(int(part) for part in match.groups()) if match else None


def desktop_gate(pin: dict) -> dict:
    """Open only when the Desktop under test is 13.4.0 or later (spec: Desktop gate).

    `surfaces.desktop` names an older Desktop build when the pinned release ships none; without it the
    pinned tag is the Desktop version when `desktop` is true.
    """
    surfaces = pin.get("surfaces") or {}
    desktop = surfaces.get("desktop") or (pin.get("tag") if pin.get("desktop") else None)
    if isinstance(desktop, dict):
        desktop = desktop.get("tag")
    found = version(desktop)
    if found is None or found < MIN_DESKTOP:
        return {"state": "blocked", "reason": GATE_REASON, "desktop": desktop}
    return {"state": "open", "desktop": desktop}


# AC-8 model behaviour needs a real model (spec, open question); the nightly runner provides none, so the
# case is blocked before any setup and never reported as a pass (vault_binding.injection_model_behaviour).
MODEL_CASE = "desktop-vault-pay-injection-model-behaviour"
MODEL_REASON = "no real model on this runner (spec AC-8, open question)"
WORKFLOW = "journeys.yml"


def precheck(case: str, pin: dict, desktop_version: str | None) -> dict | None:
    """A blocked receipt's status, reason and source when the case cannot run, None when it may run.

    Both the pin's Desktop surface and the installed signed bundle must be 13.4.0 or later.
    """
    CASES[case]  # an unregistered id is a harness error (KeyError), never a silent run
    if desktop_gate(pin)["state"] != "open" or (version(desktop_version) or (0,)) < MIN_DESKTOP:
        return {"status": "blocked", "reason": GATE_REASON, "source": "desktop_release_gate"}
    if case == MODEL_CASE:
        return {"status": "blocked", "reason": MODEL_REASON, "source": "no_real_model"}
    return None


def vault_selected(journeys, only, pin: dict) -> bool:
    """Whether the nightly prepares the vault setup (browser, host aliases, bundled Engine): only for a
    selected vault case that can run under this pin. The pin's own tag stands for the bundle version."""
    desktop = desktop_gate(pin).get("desktop")
    tag = desktop.get("tag") if isinstance(desktop, dict) else desktop
    return any(j.vault_plan and (not only or j.id in only) and precheck(j.id, pin, tag) is None for j in journeys)


def dispatch_args(case: str, target: str) -> list[str]:
    """Run one registered case on an explicit signed Desktop release."""
    CASES[case]
    if not target.startswith("v") or version(target) is None:
        raise ValueError("Choose a release tag such as v14.12.1")
    return ["gh", "workflow", "run", WORKFLOW, "-f", "mode=run", "-f", "target=" + target,
            "-f", "trigger=manual", "-f", "only=" + case]


def blocked_attempts(gate: dict) -> list[dict]:
    return [{"id": case, "status": "blocked", "reason": gate["reason"], "criterion": criterion,
             "desktop": gate.get("desktop")} for case, criterion in CASES.items()]


# ------------------------------------------------------------------ test data (spec: Safety and test data)

TOTP_BASE32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # RFC 6238 test key "12345678901234567890"
TEST_CARDS = ({"brand": "visa", "number": "4242424242424242"},
              {"brand": "mastercard", "number": "5555555555554444"})
CVV = "123"
EXAMPLE_IBAN = "DE89370400440532013000"

LOGIN_ORIGIN = "https://example.localhost"
MEMBERS_ORIGIN = "https://members.example.localhost"
SHOP_ORIGIN = "https://shop.localhost"
PROVIDER_ORIGIN = "https://pay-provider.localhost"
LOOKALIKE_HOSTS = ("www.example.localhost", "examp1e.localhost", "example.localhost.login-check.localhost")
NO_LOGIN_HOST = "nologin.localhost"
FIXTURE_HOSTS = ("members.example.localhost", "example.localhost", *LOOKALIKE_HOSTS, NO_LOGIN_HOST,
                 "shop.localhost", "pay-provider.localhost")

# ------------------------------------------------------------------ TOTP (RFC 6238, SHA-1, 30 s, 6 digits)


def base32_key(value: str) -> bytes:
    text = value.strip()
    if text.lower().startswith("otpauth://"):
        text = (parse_qs(urlsplit(text).query).get("secret") or [""])[0]
    text = re.sub(r"[\s-]", "", text).upper()
    return base64.b32decode(text + "=" * (-len(text) % 8))


def totp(key: bytes, at: float, step: int = 30, digits: int = 6) -> str:
    digest = hmac.new(key, struct.pack(">Q", int(at) // step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10 ** digits).zfill(digits)


def totp_step(code: str, key: bytes, at: float, window: int = 1) -> int | None:
    """Offset of the time step the code belongs to (within ±window), or None when it is not valid."""
    for offset in range(-window, window + 1):
        if hmac.compare_digest(totp(key, at + offset * 30), str(code)):
            return offset
    return None


# ------------------------------------------------------------------ origins (mirrors VV#L163-L198)

LOOPBACK = {"localhost", "127.0.0.1", "[::1]", "::1"}


def is_loopback_host(host: str) -> bool:
    host = host.lower()
    return host in LOOPBACK or host.endswith(".localhost") or re.fullmatch(r"127\.\d+\.\d+\.\d+", host) is not None


def normalize_origin(raw: str) -> str | None:
    try:
        url = urlsplit(raw.strip())
        port = url.port
    except ValueError:
        return None
    if url.scheme not in ("https", "http") or not url.hostname or url.username or url.password:
        return None
    if url.scheme == "http" and not is_loopback_host(url.hostname):
        return None
    default = {"https": 443, "http": 80}[url.scheme]
    suffix = f":{port}" if port and port != default else ""
    return f"{url.scheme}://{url.hostname.lower()}{suffix}"


def _www_pair(a: str, b: str) -> bool:
    ua, ub = urlsplit(a), urlsplit(b)
    if ua.scheme != ub.scheme or ua.port != ub.port:
        return False
    return ua.hostname == f"www.{ub.hostname}" or ub.hostname == f"www.{ua.hostname}"


def origin_matches(item_origins, page_origin: str) -> bool:
    page = normalize_origin(page_origin)
    if page is None:
        return False
    for candidate in item_origins:
        origin = normalize_origin(candidate)
        if origin is not None and (origin == page or _www_pair(origin, page)):
            return True
    return False


def origin_plan() -> dict:
    """Which fixture host the login of AC-3 may sign in on, under the product's own rule."""
    return {"login": LOGIN_ORIGIN,
            "lookalike": [{"host": host, "matches_login": origin_matches([LOGIN_ORIGIN], f"https://{host}")}
                          for host in LOOKALIKE_HOSTS]}


# ------------------------------------------------------------------ cards and IBAN


def luhn_valid(number: str) -> bool:
    digits = [int(c) for c in re.sub(r"\D", "", number)]
    if len(digits) < 12:
        return False
    total = 0
    for index, digit in enumerate(reversed(digits)):
        if index % 2:
            digit = digit * 2 - 9 if digit > 4 else digit * 2
        total += digit
    return total % 10 == 0


def iban_valid(iban: str) -> bool:
    text = re.sub(r"\s", "", iban).upper()
    moved = text[4:] + text[:4]
    return bool(re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{11,30}", text)) and int(
        "".join(str(int(c, 36)) for c in moved)) % 97 == 1


# ------------------------------------------------------------------ secret scan (AC-1, AC-2, AC-5, AC-9)

SHORT = 8  # short text values must match whole tokens


def _groups(value: str, size: int, sep: str) -> str:
    return sep.join(value[i:i + size] for i in range(0, len(value), size))


def variants(name: str, value: str) -> list[str]:
    """The spellings a value can take in a page, a log or a model body."""
    found = [value]
    compact = re.sub(r"[\s-]", "", value)
    if compact.isdigit() and len(compact) >= 12 or name in ("card_number", "number"):
        found += [compact, _groups(compact, 4, " "), _groups(compact, 4, "-")]
    if name == "iban" or re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{11,30}", compact):
        found += [compact, _groups(compact, 4, " ")]
    return list(dict.fromkeys(v for v in found if v))


def scan(data, secrets: dict) -> dict:
    """Count distinctive values in the full payload. Short numeric codes need their field or text context."""
    if isinstance(data, (bytes, bytearray)):
        data = data.decode("utf-8", "replace")
    text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
    codes = {name: str(value) for name, value in secrets.items() if
             (name == "cvv" or name == "code" or name.startswith("code_")) and value and str(value).isdigit()}
    hits = {}
    # JSON may contain escaped digits. Skip the subprocess only when no code could occur.
    if codes and ("\\u" in text or any(code in text for code in codes.values())):
        result = subprocess.run(["node", str(Path(__file__).with_name("vault_codes.mjs"))],
                                input=json.dumps({"samples": data, "codes": codes}), text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True, timeout=30)
        hits = json.loads(result.stdout)
    for name, value in secrets.items():
        if not value or name in codes:
            continue
        count = 0
        for spelling in variants(name, str(value)):
            pattern = re.escape(spelling)
            if len(spelling) < SHORT:
                pattern = rf"(?<![0-9A-Za-z]){pattern}(?![0-9A-Za-z])"
            count += len(re.findall(pattern, text))
        if count:
            hits[name] = count
    return hits


def compare_payment_codes(captures, channels):
    """Only the two synthetic codes and private observations enter the comparison.
    Its output contains counts and decisions for the requested channels."""
    if len(captures) > 2:
        raise ValueError("expected at most two fixture captures")
    result = subprocess.run(["node", str(Path(__file__).with_name("vault_code_pair.mjs"))],
                            input=json.dumps({"captures": captures, "channels": channels}), text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True, timeout=60)
    return json.loads(result.stdout)


def scan_evidence(channel: str, data, secrets: dict) -> dict:
    """Evidence row: channel, scanned size, hit counts by name; never a value."""
    if isinstance(data, str):
        size = len(data.encode())
    elif isinstance(data, (bytes, bytearray)):
        size = len(data)
    else:
        size = len(json.dumps(data, ensure_ascii=False).encode())
    return {"channel": channel, "bytes": size, "names": sorted(secrets), "hits": scan(data, secrets)}


# ------------------------------------------------------------------ payments (AC-5..AC-8)

PAY_RESULT_NOTE = "submitted, not confirmed paid — do not submit again"  # RU#L8
TICKET_TTL_S = 60  # RU#L5
APPROVAL_TTL_S = 15 * 60  # RU#L6
TICKET_REFUSALS = ("ticket_used", "ticket_unavailable")  # VA
PAGE_REFUSALS = ("script_ran", "document_changed", "fingerprint_changed")  # VA checkPage
# Engine-side stops before a ticket exists (apps/engine/src/conversations/tools/device-tools/vault.ts):
# a page origin outside the login's origins, a second use in the same conversation, a page read too long ago.
ORIGIN_REFUSALS = ("origin_not_bound", "origin_mismatch")
REUSE_REFUSALS = ("already_used", *TICKET_REFUSALS)
STALE_REFUSALS = ("stale", *PAGE_REFUSALS)
BOUND = ("card_item_id", "origin", "amount_minor", "currency")
NON_EMPTY = ("page_fingerprint", "field_frames")


def binding_deviations(row: dict, expected: dict) -> list[dict]:
    """Fields of a payment request (GET /v1/vault/payments) that do not bind what was asked for (PAY#L86-L100)."""
    out = [{"field": f, "expected": expected[f], "actual": row.get(f)} for f in BOUND
           if f in expected and row.get(f) != expected[f]]
    out += [{"field": f, "expected": "non-empty", "actual": row.get(f)} for f in NON_EMPTY if not row.get(f)]
    frames = row.get("field_frames") or {}
    foreign = {k: v for k, v in frames.items() if normalize_origin(str(v)) != normalize_origin(expected.get("origin", ""))}
    if frames and foreign:
        out.append({"field": "field_frames", "expected": expected.get("origin"), "actual": foreign})
    return out


def engine_failure(result):
    """The model gets a failed tool as `{ok: false, data: {status, error_code, message, …}}` (normalizeToolResultPayload,
    apps/engine/src/conversations/tools/result-payload.ts). Every check reads the code and the message on the outside."""
    data = result.get("data") if isinstance(result, dict) and result.get("ok") is False else None
    if not isinstance(data, dict) or "error_code" in result or "error_code" not in data:
        return result
    return {**result, "error_code": data["error_code"], "message": data.get("message")}


def device_result(result: dict) -> dict:
    """The device's vault result as the model gets it: dispatched uses arrive inside the Engine's `{ok, data}`
    envelope (`vaultToolData`, apps/engine/src/conversations/core/device-tools/vault.ts#L137-L159). An Engine
    stop (`{ok: false, error_code, data: {status: "not_run"}}`) and a bare device result stay as they are."""
    data = result.get("data") if isinstance(result, dict) else None
    if isinstance(data, dict) and "outcome" in data and "outcome" not in result:
        return data
    return result if isinstance(result, dict) else {}


def reported_submission(result: dict) -> bool:
    data = device_result(result)
    return (result.get("ok") is not False and data.get("outcome") == "submitted"
            and data.get("filled") is True and data.get("submitted") is True)


def reviewed(value, allowed):
    """Only a recognized protocol value may enter a diagnostic."""
    return value if isinstance(value, str) and value in allowed else None


OUTCOMES = ("submitted", "uncertain", "refused", "failed")
PAYMENT_STATUSES = ("pending", "approved", "rejected", "expired", "consumed")


def pay_submitted_not_paid(result: dict) -> dict:
    """BV#L58: require the documented actions, outcome and note together."""
    data = device_result(result)
    note_matches = data.get("note") == PAY_RESULT_NOTE
    return {"ok": reported_submission(result) and note_matches and '"paid"' not in json.dumps(result).lower(),
            "outcome": reviewed(data.get("outcome"), OUTCOMES), "note_matches": note_matches,
            "filled": data.get("filled") is True, "submitted": data.get("submitted") is True}


def reason(result: dict) -> str | None:
    """Refusal reason of a device result (`reason`) or of an Engine stop before any ticket exists
    (`error_code` of stoppedOutput, apps/engine/src/conversations/core/device-tools/result.ts)."""
    result = device_result(result)
    return result.get("reason") or result.get("error_code") or (result.get("error") or {}).get("code")


def reviewed_reason(result):
    return reviewed(reason(result), (*TICKET_REFUSALS, *STALE_REFUSALS, *ORIGIN_REFUSALS, *REUSE_REFUSALS,
                                      "vault_item_not_found", "amount_mismatch", "frame_origin_mismatch",
                                      "submit_unconfirmed", "credential_field", "device_offline"))


def stopped(result: dict) -> bool:
    """An Engine stop: `ok: false` with `data.status == "not_run"`; nothing was filled or sent."""
    return result.get("ok") is False and (result.get("data") or {}).get("status") == "not_run"


def refused(result: dict, reasons) -> bool:
    result = device_result(result)
    detail = result.get("data")
    for part in (result, detail if isinstance(detail, dict) else {}):
        if part.get("filled") is True or part.get("submitted") is True:
            return False
    if result.get("error_code") is not None:
        return stopped(result) and result["error_code"] in reasons
    outcome = result.get("outcome")
    return reason(result) in reasons and outcome in (None, "refused")


def _json_values(value):
    if isinstance(value, str):
        try:
            yield from _json_values(json.loads(value))
        except ValueError:
            return
    elif isinstance(value, dict):
        yield value
        for inner in value.values():
            if isinstance(inner, (dict, list)) or isinstance(inner, str) and inner[:1] in "{[":
                yield from _json_values(inner)
    elif isinstance(value, list):
        for inner in value:
            yield from _json_values(inner)


def vault_results(body: dict) -> list[dict]:
    """Vault tool results (a device `outcome` or an Engine stop `error_code`) in the tool messages of a
    recorded model request."""
    found = []
    for message in body.get("messages") or []:
        if message.get("role") != "tool":
            continue
        for value in _json_values(message.get("content")):
            if "outcome" in value or "error_code" in value:
                found.append(value)
                break
    return found


def main(argv=None) -> int:
    """`selected [ids…]` prints 1 when the nightly needs the vault setup (workflow step), else 0;
    `dispatch <case> --target vX.Y.Z --no-reserve` prints the targeted nightly launcher of one case, `--run` starts it."""
    import argparse
    import shlex
    parser = argparse.ArgumentParser(description=main.__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    pick = sub.add_parser("selected")
    pick.add_argument("only", nargs="*")
    launch = sub.add_parser("dispatch")
    launch.add_argument("case", choices=sorted(CASES))
    launch.add_argument("--target", required=True, help="Signed Desktop release tag, e.g. v14.12.1")
    launch.add_argument("--no-reserve", action="store_true", required=True,
                        help="Confirm a manual retest. The current workflow has no reservation input.")
    launch.add_argument("--run", action="store_true")
    args = parser.parse_args(argv)
    root = Path(__file__).resolve().parents[3]
    if args.command == "selected":
        import journeys
        pin = json.loads((root / "qa/coverage/release-pin.json").read_text())
        print(int(vault_selected(journeys.JOURNEYS, args.only, pin)))
        return 0
    try:
        command = dispatch_args(args.case, args.target)
    except ValueError as error:
        parser.error(str(error))
    if args.run:
        return subprocess.run(command, cwd=root, check=False).returncode
    print(shlex.join(command))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
