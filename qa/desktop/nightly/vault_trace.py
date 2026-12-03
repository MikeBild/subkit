"""Read the pinned Engine's completed HTTP requests and verify the scope of a vault receipt."""
from collections import Counter
from datetime import datetime
import json
import re

UUID_PATH = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
UUID_PATH_RE = re.compile(UUID_PATH)
CLAIM = re.compile(r"/v1/device-runner/secret-tickets/(" + UUID_PATH + ")/claim")
COMMAND = re.compile(r"/v1/device-runner/commands/([0-9a-f]{64})/(claim|result)")
PAYMENTS = "/v1/vault/payments"


def timestamp(value):
    try:
        when = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return when.timestamp() if when.tzinfo else None
    except (AttributeError, ValueError, OverflowError):
        return None


def completed_requests(text):
    for line in text.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict) and event.get("action") == "request.completed":
            yield event


def collection_observation(text, window, command_id):
    """Count in memory. A ticket route is attributable only between the matched command's
    successful claim and result, with no competing command. No ticket handle enters a receipt."""
    active = set()
    successes = Counter()
    scoped = {}
    opened = closed = 0
    ambiguous = False
    for event in completed_requests(text):
        when = timestamp(event.get("ts"))
        if when is None or not window[0] <= when <= window[1] or event.get("method") != "POST":
            continue
        path = str(event.get("path", "")).partition("?")[0]
        status = event.get("status")
        command = COMMAND.fullmatch(path)
        if command and status == 200:
            identifier, operation = command.groups()
            if operation == "claim":
                active.add(identifier)
                opened += int(identifier == command_id)
                if command_id in active and len(active) != 1:
                    ambiguous = True
            else:
                if identifier == command_id:
                    closed += 1
                    ambiguous |= identifier not in active
                elif command_id in active:
                    ambiguous = True
                active.discard(identifier)
        ticket = CLAIM.fullmatch(path)
        if ticket and type(status) is int:
            key = ticket[1]
            if status == 200:
                successes[key] += 1
            if command_id in active:
                scoped.setdefault(key, []).append(status)

    if not ambiguous and opened == closed == 1 and len(scoped) == 1:
        key, statuses = next(iter(scoped.items()))
        return statuses, successes[key] > 1
    # Without an identified ticket we can still observe this invariant on the isolated
    # Engine. Report it separately from the unverified collection for the chat.
    duplicate = command_id is not None and any(count > 1 for count in successes.values())
    return None, duplicate


APPROVED_LEGS = ("redaction-card", "pay", "pay-reuse", "pay-total-change", "pay-page-change", "pay-drop", "pay-frame")
HELD_LEGS = ("pay-expiry", "pay-injection")


def valid_uuid(value):
    return isinstance(value, str) and UUID_PATH_RE.fullmatch(value) is not None


def trace_id(value):
    if valid_uuid(value) or isinstance(value, str) and re.fullmatch("[0-9a-f]{32}", value):
        return value
    return None


def payment_readback(trace, requests, for_review):
    """Join each authenticated client response to exactly one completed Engine request."""
    chat, payment, person = (trace.get(k) for k in ("conversation_id", "payment_id", "owner_id"))
    seen = trace.get("observations")
    if not all(map(valid_uuid, (chat, payment, person))) or not isinstance(seen, dict):
        return False
    expected = {
        "create": ("POST", "/v1/conversations", chat, (200, 201)),
        "conversation": ("GET", "/v1/conversations/" + chat, chat, (200,)),
        "approve": ("POST", f"{PAYMENTS}/{payment}/approve", payment, (200,)),
        "owner_listing": ("GET", PAYMENTS, payment, (200,)),
        "audit": ("GET", "/v1/audit-log", payment, (200,)),
        "reader_listing": ("GET", PAYMENTS, payment, (403,)),
    }
    when = {}
    for role, (method, path, resource, statuses) in expected.items():
        observed = seen.get(role)
        if not isinstance(observed, dict) or (observed.get("owner_id"), observed.get("resource_id")) != (person, resource):
            return False
        token = trace_id(observed.get("trace_id"))
        matches = [(i, r) for i, r in enumerate(requests) if token and r.get("trace_id") == token]
        if len(matches) != 1:
            return False
        i, request = matches[0]
        if (request.get("method"), request.get("path")) != (method, path):
            return False
        if observed.get("status") != request["status"]:
            return False
        if not for_review and request["status"] not in statuses:
            return False
        if role == "owner_listing" and (observed.get("conversation_id") != chat
                                        or observed.get("state") not in ("approved", "consumed")):
            return False
        # Some Engine logs expose only the pathname. The client observation also
        # identifies the exact query by its response trace. Reject conflicting log scope.
        if request.get("query_scope") is not None and not (
                role == "audit" and request["query_scope"] == "vault_payment" and request.get("resource_id") == payment):
            return False
        when[role] = (timestamp(request["ts"]), i)
    return (when["create"] < min(when["conversation"], when["approve"])
            and max(when["approve"], when["conversation"]) < when["owner_listing"] < when["audit"] < when["reader_listing"])


def leg_trace_ok(trace, leg, run_start, run_end, *, for_review=False):
    """Validate the routes of the selected leg. Scope and expectations come from the journey."""
    if not isinstance(trace, dict) or trace.get("leg") != leg or trace.get("source") != "bundled_engine_log":
        return False
    leg = leg.removesuffix("-comparison")
    chat = trace.get("conversation_id")
    start, end = timestamp(trace.get("started")), timestamp(trace.get("finished"))
    if not valid_uuid(chat) or start is None or end is None or not run_start <= start <= end <= run_end:
        return False

    operations = {}
    requests = trace.get("requests")
    if not isinstance(requests, list):
        return False
    for index, request in enumerate(requests):
        if not isinstance(request, dict):
            return False
        when = timestamp(request.get("ts"))
        if when is None or not start <= when <= end:
            return False
        method, path, status = (request.get(k) for k in ("method", "path", "status"))
        if (not isinstance(method, str) or not isinstance(path, str)
                or type(status) is not int or not 100 <= status <= 599):
            return False
        operations.setdefault((method, path), []).append((when, index, status))

    if leg == "pay":
        return payment_readback(trace, requests, for_review)

    def observations(method, path, *expected):
        return [(when, index) for when, index, status in operations.get((method, path), [])
                if for_review or status in expected]

    if not (observations("POST", "/v1/conversations", 200, 201)
            and observations("GET", "/v1/conversations/" + chat, 200)):
        return False
    if leg == "sign-in" or leg.startswith("lookalike:"):
        item = trace.get("item_id")
        return bool(valid_uuid(item) and observations("GET", f"/v1/vault/{item}/activity", 200)
                    and observations("GET", "/v1/audit-log", 200))
    if leg not in APPROVED_LEGS + HELD_LEGS:
        return True
    payment = trace.get("payment_id")
    if not valid_uuid(payment):
        return False
    approve_path = f"{PAYMENTS}/{payment}/approve"
    owner = observations("GET", PAYMENTS, 200)
    if leg == "pay-injection":
        return bool(owner)
    if leg == "pay-expiry":
        late = observations("POST", approve_path, 409, 410)
        return bool(owner and late and min(owner) < max(late))
    approved = observations("POST", approve_path, 200)
    if not approved:
        return False
    if leg == "redaction-card":
        return True
    owner_after_approval = [at for at in owner if at > min(approved)]
    return bool(owner_after_approval)
