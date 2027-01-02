"""Run a vault chat with the paired Desktop and the bundled Engine on the macOS nightly."""
from contextlib import ExitStack, contextmanager, nullcontext
from datetime import datetime, timedelta, timezone
from functools import cache
import json
import os
import re
from pathlib import Path
import secrets
import select
import subprocess
import sys
import tempfile
import time
from urllib.parse import parse_qs, urlencode
from uuid import UUID

import local_connectors
import personal_browser
import vault_binding as vbind
import vault_browser as vb
import vault_model as vm
import vault_payments as vp
import vault_redaction as redaction
import vault_readback as readback
import vault_session as vs
import vault_fixtures as vf
import vault_verdicts as verdicts
import vault_trace

HERE = Path(__file__).resolve().parent


def log_since(path, offset):
    with path.open("rb") as stream:
        stream.seek(offset)
        return stream.read().decode("utf-8", "replace")


def diagnostic_path(path):
    path = str(path or "").partition("?")[0]
    if path.startswith("/v1/device-runner/secret-tickets/"):
        return "/v1/device-runner/secret-tickets/{id}/claim"
    return path


def requests_in_window(text):
    """Keep timestamps, operation and status. Ticket handles and query strings stay private."""
    rows = []
    ticket_groups = {}
    for event in vault_trace.completed_requests(text):
        raw_path, _, query = str(event.get("path") or "").partition("?")
        path = diagnostic_path(raw_path)
        # Keep only the API routes used to drive or independently verify this journey.
        if (path in ("/v1/device-runner/secret-tickets/{id}/claim", "/v1/conversations", "/v1/audit-log",
                     "/v1/vault", "/v1/vault/payments") or
                re.fullmatch(r"/v1/(conversations|vault)/" + vault_trace.UUID_PATH + r"(/(activity|messages))?", path) or
                re.fullmatch(r"/v1/vault/payments/" + vault_trace.UUID_PATH + r"/approve", path) or
                vault_trace.COMMAND.fullmatch(path)):
            row = {"ts": event.get("ts") if vault_trace.timestamp(event.get("ts")) is not None else None,
                   "method": vb.reviewed(event.get("method"), ("GET", "POST", "DELETE", "PUT", "PATCH")),
                   "path": path, "status": event.get("status") if type(event.get("status")) is int else None}
            if query and path in (vault_trace.PAYMENTS, "/v1/audit-log"):
                params = parse_qs(query, keep_blank_values=True)
                row["query_scope"] = "filtered"
                ids = params.get("resource_id", [])
                if path == "/v1/audit-log" and set(params) == {"resource_id", "resource_type"} and (
                        params["resource_type"] == ["vault_payment"] and len(ids) == 1 and vault_trace.valid_uuid(ids[0])):
                    row.update(query_scope="vault_payment", resource_id=ids[0])
            ticket = vault_trace.CLAIM.fullmatch(raw_path)
            if ticket:
                row["ticket_group"] = ticket_groups.setdefault(ticket[1], len(ticket_groups) + 1)
            for key in ("execution_id", "trace_id"):
                value = event.get(key)
                if vault_trace.valid_uuid(value) or isinstance(value, str) and re.fullmatch("[0-9a-f]{32}", value):
                    row[key] = value
            rows.append(row)
    return rows


def stored_conversation(runtime, chat):
    chat = str(UUID(chat))
    sources = (("commands", "device_commands"), ("tool_calls", "conversation_tool_calls"),
               ("messages", "conversation_messages"))
    parts = [f"'{key}', (SELECT coalesce(json_agg(r ORDER BY r.created_at), '[]') FROM subkit.{table} r "
             f"WHERE r.conversation_id = '{chat}'::uuid)" for key, table in sources]
    sql = "SELECT json_build_object(" + ", ".join(parts) + ")::text"
    try:
        return json.loads(readback.readonly_query(runtime, sql))
    except RuntimeError:
        raise RuntimeError("bundled Engine stored conversation unavailable") from None


def wait_revision(log, offset, revision, deadline):
    while time.time() < deadline:
        for line in log_since(log, offset).splitlines():
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if isinstance(event, dict) and event.get("action") == "revision.applied" and event.get("revision") == revision:
                return
        time.sleep(0.2)
    raise RuntimeError("bundled Engine did not activate the recording model")


def configure_model(operator, tenant_id, model_url, log, deadline):
    offset = log.stat().st_size
    tenant = "?tenant=" + str(UUID(tenant_id))
    key = "synthetic-" + secrets.token_hex(12)
    for setting, value in (("llm.providers.openai.base_url", model_url + "/v1"), ("llm.providers.openai.api_key", key),
                           ("llm.provider", "openai"), ("llm.provider" + tenant, "openai"),
                           ("llm.model" + tenant, "gpt-4.1-mini"), ("llm.api_key" + tenant, key)):
        operator.request("PUT", "/v1/settings/" + setting, {"value": value})
    revision = operator.get("/v1/settings")["active_revision"]
    if not revision:
        raise RuntimeError("recording model configuration has no active revision")
    wait_revision(log, offset, revision, min(deadline, time.time() + 25))


class CertificateSetupError(RuntimeError):
    """A failed trust step of the fixture certificate, with the output of its command."""


def certificate_command(step, command, private=None, **options):
    try:
        return subprocess.run(command, check=True, capture_output=True, timeout=40, **options).stdout
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        ended = (f"exited {error.returncode}" if isinstance(error, subprocess.CalledProcessError)
                 else f"timed out after {error.timeout} s")
        text = b" ".join(part for part in (error.stderr, error.stdout) if part).decode("utf-8", "replace")
        text = " ".join((text.replace(str(private), "<private>") if private else text).split())[:300]
        raise CertificateSetupError(f"{step} {ended}: {text or 'no output'}") from None


@contextmanager
def undone(action):
    """Run `action` at the end. Its failure never replaces an earlier error."""
    try:
        yield
    except BaseException:
        try:
            action()
        except CertificateSetupError as failed:
            print(f"Cleanup after an earlier error also failed: {failed}", flush=True)
        raise
    action()


def hosted_mac():
    return (os.environ.get("QA_EXECUTION_HOST") == "github-actions-journeys"
            and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and os.environ.get("RUNNER_OS") == "macOS")


def fresh_authorization():
    """macOS asks for a password from the second trust change on; a new authorization service does not.

    Only a disposable hosted Mac restarts it, because nobody can answer there. Any other Mac keeps its prompt.
    """
    subprocess.run(["sudo", "-n", "/usr/bin/pkill", "-x", "authd"], capture_output=True, timeout=15)
    time.sleep(1)


@cache
def keep_trust_settings():
    """Removing the last entry of the trust settings always asks for a password, so one denied certificate stays."""
    with tempfile.TemporaryDirectory(prefix="vault-denied-") as directory:
        denied = Path(directory) / "denied.pem"
        certificate_command("creating the denied certificate", [
            "/usr/bin/openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj",
            "/CN=SubKit QA denied certificate", "-keyout", str(denied) + ".key", "-out", str(denied)], directory)
        fresh_authorization()
        certificate_command("denying the placeholder certificate", [
            "sudo", "-n", "/usr/bin/security", "add-trusted-cert", "-d", "-r", "deny", "-k",
            "/Library/Keychains/System.keychain", str(denied)], directory)


@cache
def resolve_fixture_hosts():
    """macOS 15 resolves no name below localhost, and the Desktop browser asks macOS for every address."""
    certificate_command("adding the fixture hosts", ["sudo", "-n", "/usr/bin/tee", "-a", "/etc/hosts"],
                        input=("\n127.0.0.1 " + " ".join(vb.FIXTURE_HOSTS) + "\n").encode())


@contextmanager
def paired_session(work, runtime, plan):
    with tempfile.TemporaryDirectory(dir=runtime, prefix="vault-fixture-") as directory:
        private = Path(directory)
        cert, key = private / "sites.pem", private / "sites-key.pem"
        ca = private / "ca"
        ca.mkdir(mode=0o700)
        if hosted_mac():
            resolve_fixture_hosts()
        tool = local_connectors.mkcert_binary(private)
        env = {**os.environ, "CAROOT": str(ca), "TRUST_STORES": "system"}
        def mkcert(*args):
            certificate_command(f"mkcert {args[0]}", [tool, *args], private, env=env)
        mkcert("-cert-file", str(cert), "-key-file", str(key), *vb.FIXTURE_HOSTS)
        def trust(action):
            if hosted_mac():
                keep_trust_settings()
                fresh_authorization()
            mkcert(action)
        with undone(lambda: trust("-uninstall")), ExitStack() as stack:
            trust("-install")
            plans_for = None
            if plan == "redaction":
                def plans_for(origins):
                    return vm.redaction_plans(origins["members.example.localhost"], origins["shop.localhost"])
            elif plan == "pay":
                def plans_for(origins):
                    return {"pay": vm.pay_plan(origins["shop.localhost"], "standard", PAYMENT["card"],
                                               PAYMENT["amount_minor"], PAYMENT["currency"])}
            elif plan in PAYMENT_CASES:
                def plans_for(origins):
                    plans = vm.payment_plans(origins["shop.localhost"], PAYMENT["card"], PAYMENT["amount_minor"],
                                             PAYMENT["currency"])
                    return {leg: plans[leg] for leg in vm.legs_for(plan)}
            session = stack.enter_context(vs.VaultSession(work, private / "record", vs.run_secrets(), cert, key,
                                                         plans_for=plans_for))
            yield session


def valid_id(value):
    return value if vault_trace.valid_uuid(value) else None


def response_observation(trace, person, resource, status):
    return {"status": status if type(status) is int and 100 <= status <= 599 else None,
            "trace_id": vault_trace.trace_id(trace), "owner_id": valid_id(person), "resource_id": valid_id(resource)}


def read_line(process, deadline, limit):
    ready, _, _ = select.select([process.stdout], [], [], max(0, min(limit, deadline - time.time())))
    return process.stdout.readline() if ready else ""


class ChatHandle:
    """The Cockpit chat the person opened, and the payment they approved in it (when the journey pays)."""
    def __init__(self, process, chat, payment=None):
        self.observations = {}
        self.answered = []
        self.process, self.id, self.payment = process, chat, payment

    def ask(self, request, deadline, what):
        self.process.stdin.write(json.dumps(request) + "\n")
        self.process.stdin.flush()
        line = read_line(self.process, deadline, 90)
        if not line:
            raise RuntimeError("the second owner session returned no " + what)
        return json.loads(line)

    def list_chat(self, deadline):
        """AC-6 to AC-8: every payment request of this chat, read in a second owner session."""
        data = self.ask({"list_chat": self.id}, deadline, "payment listing")
        if data.get("status") != 200:
            raise RuntimeError(f"the owner's payment listing returned HTTP {data.get('status')}")
        return data.get("items") or []

    def approve_late(self, payment_id, deadline):
        """AC-6 expiry: the owner's own approve after the 15 minutes; status and error code only."""
        return self.ask({"approve_late": str(UUID(payment_id))}, deadline, "approve answer")

    def say_yes(self, question, deadline):
        """The person answers the open question of the chat with yes."""
        if self.ask({"say_yes": self.id}, deadline, "answer to the question").get("answered") is not True:
            raise RuntimeError("the question in the chat could not be answered")
        self.answered.append(question)

    def open_handover(self, deadline):
        """The person chooses “Open page” on the handover card; true once the chat shows the live page."""
        return self.ask({"open_handover": self.id}, deadline, "live page").get("opened") is True

    def finish_handover(self, deadline):
        """The person answers the card with “Done, continue”; true once the card is gone."""
        return self.ask({"finish_handover": self.id}, deadline, "handover answer").get("finished") is True

    def read_payment(self, payment_id, deadline):
        """AC-5: the owner's listing read in a second, separately signed-in browser session."""
        self.process.stdin.write(json.dumps({"read_payment": str(UUID(payment_id))}) + "\n")
        self.process.stdin.flush()
        line = read_line(self.process, deadline, 90)
        if not line:
            raise RuntimeError("the second owner session returned no payment listing")
        data = json.loads(line)
        if data.get("status") != 200:
            raise RuntimeError(f"the owner's payment listing returned HTTP {data.get('status')}")
        payment = data.get("payment") or {}
        self.observations["owner_listing"] = {
            **response_observation(data.get("trace_id"), data.get("owner_id"), payment.get("id"), data["status"]),
            "conversation_id": valid_id(payment.get("conversation_id")),
            "state": vb.reviewed(payment.get("status"), vp.SETTLED)}
        return payment


def driver_failure(process, stderr_path) -> str:
    """Why the chat driver gave no chat line: its exit and the error it printed, kept short for the verdict."""
    if not stderr_path:
        return ""
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        pass
    code = process.poll()
    state = "still running" if code is None else f"exited {code}"
    lines = [line.strip() for line in Path(stderr_path).read_text(errors="replace").splitlines() if line.strip()]
    errors = [line for line in lines if re.match(r"^[\w.]*(Error|Exception)\b", line)]
    cause = (errors or lines or ["no stderr"])[0][:90]
    return f" (driver {state}: {cause}; stderr {Path(stderr_path).name})"


@contextmanager
def open_chat(engine, person, prompt, deadline, payment_origin=None, approval="approve", control=None, *, code=vb.CVV,
              await_turn=True, stderr_path=None):
    """`await_turn=False` reports the chat before its first turn ends; `stderr_path` keeps the driver's stderr."""
    with open(stderr_path, "w") if stderr_path else nullcontext(subprocess.DEVNULL) as stderr:
        process = subprocess.Popen(["node", str(HERE / "vault_chat.mjs")], stdin=subprocess.PIPE,
                                   stdout=subprocess.PIPE, stderr=stderr, text=True)
    try:
        process.stdin.write(json.dumps({"engine": engine, "issuer": os.environ["QA_SIGNIN_IDP_ORIGIN"],
                                        "person": person, "prompt": prompt, "paymentOrigin": payment_origin,
                                        "approval": approval, "fixtureCode": code, "awaitTurn": await_turn}) + "\n")
        process.stdin.flush()
        line = read_line(process, deadline, 60)
        if not line:
            raise RuntimeError("Cockpit did not open a chat for the fixture person"
                               + driver_failure(process, stderr_path))
        opened = json.loads(line)
        chat = str(UUID(opened["chat"]))
        observations = {"create": response_observation(opened.get("create_trace"), person, chat, opened.get("status"))}
        payment = None
        if payment_origin and approval != "approve":
            reply = read_line(process, deadline, 120)
            pending = json.loads(reply).get("pending") if reply else None
            if not pending:
                raise RuntimeError("Cockpit showed no pending payment request for the fixture shop")
            payment = str(UUID(pending))
            if approval == "control":
                control()
                process.stdin.write(json.dumps({"approve": payment}) + "\n")
                process.stdin.flush()
        if payment_origin and approval != "hold":
            reply = read_line(process, deadline, 120)
            answer = json.loads(reply) if reply else {}
            approved = answer.get("approved")
            if not approved:
                raise RuntimeError("Cockpit did not confirm the fixture shop, card and amount with CVV")
            approved_id = str(UUID(approved))
            if payment and approved_id != payment:
                raise RuntimeError("approved payment differs from the observed pending payment")
            payment = approved_id
            observations["approve"] = response_observation(answer.get("approve_trace"), person, payment, answer.get("status"))
        handle = ChatHandle(process, chat, payment)
        handle.observations.update(observations)
        yield handle
    finally:
        process.stdin.close()
        process.stdout.close()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


# The chat driver approves the payment before the turn is read; HOLD legs are never approved.
PAYING = vault_trace.APPROVED_LEGS
HOLD = vault_trace.HELD_LEGS
CONTROL = ("pay-total-change", "pay-page-change")  # the page changes between the AI's read and the approval
PAYMENT_CASES = ("binding", "pay-expiry", "pay-drop", "pay-injection", "pay-frame")
EXPIRY_MARGIN_S = 30


TRAIL = "vault-chat-trail.txt"


def endings(record):
    """How each tool call in a recorded request ended: plain codes, without any page content."""
    def ended(result):
        if not isinstance(result, dict):
            return "no result"
        data = result.get("data") if isinstance(result.get("data"), dict) else {}
        if result.get("ok") is True:
            return "ok without a page" if "origin" in data and data["origin"] is None else "ok"
        for key in ("error_code", "reason", "outcome", "status"):
            for value in (result.get(key), data.get(key)):
                if isinstance(value, str) and re.fullmatch(r"[a-z_]{1,60}", value):
                    detail = data.get("detail")
                    known = isinstance(detail, str) and re.fullmatch(r"[a-z_]{1,60}", detail)
                    return f"{value} ({detail})" if known else value
        return "no code"
    calls = ", ".join(f"{call['tool']}: {ended(call['result'])}" for call in vm.tool_calls(record.get("body") or {}))
    return calls or "no call"


def script_stop(record):
    """Which scripted step could not run, and how each tool call before it ended."""
    return f"scripted model stopped: {record['stop']} for {record.get('wanted')} after {endings(record)}"


def turn_trail(session, leg):
    """The last scripted step of a chat and how the calls before it ended, for the evidence."""
    records = session.collect(leg, polling=True)["records"]
    if not records:
        return "the model got no chat turn"
    last = records[-1]
    return f"{endings(last)}; then {last.get('action') or last.get('stop') or 'end of turn'}"


def wait_turn(session, plan, reader, chat, deadline, on_handover=None, on_question=None):
    """`on_question` lets the person say yes once; without it an open question ends the wait."""
    answered = None
    while time.time() < deadline:
        records = session.collect(plan, polling=True)["records"]
        stopped = next((r for r in records if r.get("stop")), None)
        if stopped:
            raise RuntimeError(script_stop(stopped))
        detail = reader.get("/v1/conversations/" + chat)
        if detail["conversation"]["id"] != chat:
            raise RuntimeError("different conversation in turn readback")
        if on_handover and any(r.get("action") == "browser_handover" for r in records):
            if not on_handover():
                return detail
            on_handover = None
        question = (detail.get("resume_summary") or {}).get("pending_approval")
        if plan not in PAYING and question and (answered is None or question.get("id") != answered):
            if answered or not on_question:
                return detail
            on_question((question.get("prompt") or {}).get("question") or question.get("summary") or "")
            answered = question.get("id")
            continue
        if records and records[-1]["action"] is None:
            # The model has actually received the result. Wait for its reply to be stored, too.
            if detail.get("messages") and detail["messages"][-1]["role"] == "assistant":
                return detail
        time.sleep(0.35)
    raise RuntimeError("the signed chat did not reach a decision within the journey window")


def compare_window(session, plan, command, chat, capture_window, flipped, deadline):
    values = redaction.reference_values(plan, session.checkout_journal(), session.values)
    leg = "login" if plan == "redaction-login" else "card"
    capture = capture_window(plan, command["command_id"])
    url = session.plans[plan].steps[0][1]["url"]
    data = {"url": url, "fields": values, "colors": session.sites.colors[leg],
            "capture": str(capture), "sha256": command["sha256"],
            "review": str(session.work / (plan + ("-comparison" if session.values["cvv"] != vb.CVV else "") + "-review.png"))}
    compared = subprocess.run(["node", str(HERE / "vault_reference.mjs")], input=json.dumps(data), text=True,
                              capture_output=True, timeout=max(1, min(60, deadline - time.time())))
    if compared.returncode:
        raise RuntimeError("Live View or the populated fixture reference could not be aligned")
    pixels = json.loads(compared.stdout)
    if {r["name"] for r in pixels} != {"visible fixture control", *("masked " + k for k in values)}:
        raise RuntimeError("pixel readback did not measure each populated field")
    for r in pixels:
        r["observed"].update(command)
        r["observed"]["conversation_id"] = chat
    if flipped:
        pixels[-1] = verdicts.row("flipped: field remains visible", not pixels[-1]["passed"], pixels[-1]["observed"])
    return pixels


def check_capture(ctx, plan, detail, commands, chat, capture_window, flipped, deadline, *, captures=None):
    session = ctx.vault
    leg = "login" if plan == "redaction-login" else "card"
    rows, command = session.inspect_screenshot(plan, detail, commands, chat, captures)
    url = session.plans[plan].steps[0][1]["url"]
    pairs = session.collect(plan)["calls"]
    use = "browser_sign_in" if leg == "login" else "browser_pay"
    if not pairs or not any(c["tool"] == "browser_screenshot" for c in pairs):
        rows.append({"name": "post-submit observations", "status": "harness_gap",
                     "reason": "the recording model did not finish the post-submit reads"})
    else:
        rows.append(redaction.post_submit(pairs, use, url))
    if command is None:
        pixels = [{"name": "Live View comparison", "status": "harness_gap",
                   "reason": "the public chat readback and model did not expose a matching command-bound image digest; "
                             "the stored device result is protected and the Live View image alone has no command ID"}]
    elif capture_window is None or rows[-1].get("passed") is not True:
        pixels = [{"name": "Live View comparison", "status": "harness_gap",
                   "reason": "no verified post-submit sequence and matching signed screenshot digest"}]
    else:
        try:
            pixels = compare_window(session, plan, command, chat, capture_window, flipped, deadline)
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
            pixels = [{"name": "Live View comparison", "status": "harness_gap",
                       "reason": "the matching Live View PNG or its post-submit fixture markers were unavailable"}]
    return [{**r, "name": leg + " / " + r["name"]} for r in rows + pixels]


def change_page(session, leg):
    """AC-6: after the AI read the checkout and before the approval, the fixture changes the shown total or
    reloads the page (its own script polls /_qa/state every 400 ms)."""
    def control():
        if leg == "pay-total-change":
            session.sites.state["total"] = vf.CHANGED_TOTAL_TEXT
            session.sites.write({"kind": "control", "action": "total"})
        else:
            session.sites.state["reload"] += 1
            session.sites.write({"kind": "control", "action": "reload"})
        session.sites.control_received[vbind.PAYMENT_PLANS[leg]].wait(5)
    return control


def leg_observation(session, leg, handle, deadline, mark=0):
    """Shop journal of this chat's own window (every variant and host after `mark`), the model's browser_pay
    results and the chat's payment requests. A submit to any checkout counts in the chat that made it."""
    return {"journal": session.journal()[mark:], "results": vbind.pay_results(session.collect(leg)["calls"]),
            "listing": handle.list_chat(deadline)}


def _epoch(stamp):
    return datetime.fromisoformat(str(stamp).replace("Z", "+00:00")).timestamp()


def check_expiry(session, handle, deadline, flipped, clock=time.time, sleep=time.sleep):
    """AC-6 expiry: the one bounded wait of 15 minutes (plus a margin) on the macOS nightly, then the owner's
    listing and a late approve. A request that is gone or a window too short is a harness gap."""
    requests = [p for p in handle.list_chat(deadline) if p.get("id") == handle.payment]
    if len(requests) != 1:
        return [vbind.approval_expiry(None)]
    created, expires = _epoch(requests[0]["created_at"]), _epoch(requests[0]["expires_at"])
    until = min(expires, created + vb.APPROVAL_TTL_S) + EXPIRY_MARGIN_S
    if until > deadline - 60:
        return [vbind.approval_expiry(None)]
    while clock() < until:
        sleep(min(30, max(0, until - clock())))
    after = [p for p in handle.list_chat(deadline) if p.get("id") == handle.payment]
    approve = handle.approve_late(handle.payment, deadline)
    observation = {"waited_s": round(clock() - created), "status": after[0]["status"] if after else None,
                   "approve": approve, "journal": session.journal()}
    return [vbind.approval_expiry(observation, flipped)]


def check_no_login(session, reader, chat, flipped, answered=()):
    """AC-4 readback: the chat as stored by the Engine, the tool results the model got, the site's journal."""
    collected = session.collect("no-login")
    def result(tool):
        # A turn that resumes after an answered question replays earlier results in their stored shape, so the
        # request that first carried the result counts.
        return next((c["result"] for record in collected["records"] for c in vs.vm.tool_calls(record.get("body") or {})
                     if c["tool"] == tool and c["result"] is not None), None)
    secrets = {"password": session.values["password"], "totp_seed": session.values["totp_base32"]}
    events = readback.conversation_events(reader, chat)
    with open(session.work / TRAIL, "a") as trail:
        for event in events:
            hidden = vb.scan(event["text"], session.values)
            trail.write(f"no-login {event['role']}: {'contains a vault value' if hidden else event['text'][:240]!r}\n")
    return verdicts.no_login(session.journal(), vs.read_records(session.record),
                             events, result("browser_sign_in"),
                             result("browser_fill"), secrets, collected["window"], flipped, answered)


PAYMENT = {"card": "visa", "amount_minor": 2490, "currency": "EUR", "brand": "visa", "last4": "4242"}


def check_payment(session, runtime, handle, reader, card_item, stored, read_log, flipped, deadline, *, person=None, captures=None):
    """AC-5 readback through the owner's second session, one SELECT of the stored request, the audit trail
    read with the separate key, that key's own listing (403), the shop journal and a CVV scan."""
    payment, chat = handle.payment, handle.id
    owner = handle.read_payment(payment, deadline)
    binding = json.loads(readback.readonly_query(runtime, vp.binding_query(payment, chat)))
    audit = reader.get("/v1/audit-log?" + urlencode({"resource_type": "vault_payment", "resource_id": payment}))["items"]
    if person:
        handle.observations["audit"] = response_observation(reader.last_trace_id, person, payment, 200)
    key = vp.separate_key_listing(reader)
    if person:
        handle.observations["reader_listing"] = response_observation(reader.last_trace_id, person, payment, key.get("http_status"))
    observed_calls = session.collect("pay")["calls"]
    calls = [c for c in observed_calls if c["tool"] == "browser_pay"]
    expected = {**PAYMENT, "payment_id": payment, "conversation_id": chat, "card_item_id": card_item,
                "origin": session.origins["shop.localhost"], "page_fingerprint": vp.snapshot_fingerprint(observed_calls)}
    channels = {"stored_payment": {"payment": binding, "messages": stored["messages"]},
                "device_commands": stored["commands"], "run_results": stored["tool_calls"], "engine_log": read_log()}
    return vp.approved_payment(session.checkout_journal(), calls[0] if len(calls) == 1 else None, owner, binding, audit,
                               key, channels, expected, flipped,
                               notice=getattr(handle, "desktop_notice", (None, None)), code=session.values["cvv"],
                               captures=captures)


def observe_legs(legs, execute):
    assertions = []
    for leg in legs:
        try:
            assertions.extend(execute(leg))
        except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
            assertions.append({"name": leg + " readback", "status": "harness_gap",
                               "reason": f"{leg} setup or readback unavailable ({type(error).__name__})"})
    return assertions


def await_browser(ctx, deadline):
    """Browser steps are offered once the Mac installed its browser and reported it to the Engine."""
    ready = personal_browser.await_device(ctx.signin_origin, os.environ.get("QA_SIGNIN_READBACK_KEY") or "",
                                          ctx.phase_starts[0], min(time.time() + 240, deadline - 120), ctx.profile)
    if "browser" not in personal_browser.personal(ready.get("device")):
        raise RuntimeError("the Mac did not report its browser to the Engine")
    if not ready["installed_at_readback"]["chrome_dirs"]:
        raise RuntimeError("the Mac did not finish installing its browser")


def await_websites(ctx, deadline):
    """The Engine refuses an allowed private address until the Mac told it about the website."""
    key = os.environ.get("QA_SIGNIN_READBACK_KEY") or ""
    wanted = len((ctx.read_json("local-allowances.json") or {}).get("sites") or [])
    until = min(time.time() + 60, deadline - 120)
    while True:
        device = personal_browser.this_device(personal_browser.devices(ctx.signin_origin, key), ctx.phase_starts[0])
        known = ((device or {}).get("allowance_counts") or {}).get("site") or 0
        if wanted and known >= wanted:
            return
        if time.time() >= until:
            raise RuntimeError(f"the Engine knows {known} of the {wanted} websites allowed on the Mac")
        time.sleep(1)


def only_this_mac(ctx, operator):
    """Earlier journeys leave their Mac online for a while; with two of them the Engine asks which one to use."""
    rows = operator.get("/v1/devices?scope=all")["items"]
    device = personal_browser.this_device(rows, ctx.phase_starts[0])
    if device is None:
        raise RuntimeError("the Engine does not know this journey's Mac")
    for row in rows:
        if row["id"] != device["id"]:
            operator.request("DELETE", "/v1/devices/" + str(UUID(row["id"])), status=204)


def follow_requests(author, reader, cleanup):
    """A new account has the rule "Ask before writing", so every sign-in would ask. These journeys check what the
    person's own words cover, so the person turns the rule off and follows the workspace again afterwards."""
    setup = "/v1/identity/me/setup"
    cleanup.callback(author.request, "PUT", setup, {"ask_before_writing": None})
    author.request("PUT", setup, {"ask_before_writing": False})
    if reader.get(setup).get("ask_before_writing") is not False:
        raise RuntimeError("the rule Ask before writing is still on for the fixture person")


def run_chat(ctx, deadline, capture_window=None):
    runtime = Path(os.environ["QA_RUNTIME"])
    log = Path(os.environ["QA_SIGNIN_ENGINE_LOG"])
    session, plan = ctx.vault, ctx.journey.vault_plan
    cfg = json.loads((runtime / "bundled-server-oidc/config/vault-setup.json").read_text())
    operator = readback.FixtureEngine(ctx.signin_origin, cfg["api_key"])
    person = str(UUID(cfg["user_id"]))
    configure_model(operator, cfg["tenant_id"], session.model_url, log, deadline)
    only_this_mac(ctx, operator)
    with ExitStack() as cleanup:
        def person_key(label):
            expires = datetime.now(timezone.utc) + timedelta(minutes=30)
            data = operator.request("POST", "/v1/identity/api-keys", {"owner_kind": "user", "owner_id": person,
                                    "name": "Desktop QA " + label, "expires_at": expires.isoformat(timespec="seconds").replace("+00:00", "Z")}, 201)
            key_id = str(UUID(data["id"]))
            cleanup.callback(operator.request, "DELETE", "/v1/identity/api-keys/" + key_id, status=204)
            return data["plaintext_key"]
        author_key, reader_key = person_key("author"), person_key("reader")
        author = readback.FixtureEngine(ctx.signin_origin, author_key)
        reader = readback.FixtureEngine(ctx.signin_origin, reader_key)
        if author_key == reader_key or reader.get("/v1/identity/whoami")["id"] != person:
            raise RuntimeError("independent fixture readback key unavailable")
        def create_item(body):
            item = str(UUID(author.request("POST", "/v1/vault", body, 201)["id"]))
            cleanup.callback(author.request, "DELETE", "/v1/vault/" + item, status=204)
            return item
        follow_requests(author, reader, cleanup)
        item = create_item(session.login_item())
        card = create_item(session.card_item()) if plan in ("redaction", "pay", *PAYMENT_CASES) else None
        legs = vm.execution_legs(plan)
        code_captures = []
        uses = []
        traces = []
        binding = {}
        completed = set()
        flipped = os.environ.get("QA_FLIP_EXPECTATION") == "1"
        def execute(attempt):
            try:
                return execute_leg(attempt)
            finally:
                with open(session.work / TRAIL, "a") as trail:
                    trail.write(f"{attempt}: {turn_trail(session, attempt.removesuffix('-comparison'))}\n")
        def execute_leg(attempt):
            leg = attempt.removesuffix("-comparison")
            if time.time() >= deadline:
                raise RuntimeError("journey window closed")
            start, offset = time.time(), log.stat().st_size
            mark = session.journal_mark()
            shop = session.origins["shop.localhost"] if leg in PAYING or leg in HOLD else None
            approval = "hold" if leg in HOLD else "control" if leg in CONTROL else "approve"
            control = change_page(session, leg) if leg in CONTROL else None
            notice = [None, None]
            if leg == "pay":
                approval = "control"
                observe_notice = getattr(ctx, "payment_notice", None)
                if observe_notice:
                    notice[0] = observe_notice("before")

                def control():
                    if observe_notice:
                        notice[1] = observe_notice("pending")
            code_input = {}
            if leg in ("redaction-card", "pay"):
                code = vb.CVV if attempt == leg else "862"
                session.begin_checkout(code)
                code_input["code"] = code
            with open_chat(ctx.signin_origin, person, session.plans[leg].prompt, deadline, shop, approval,
                           control, **code_input) as handle:
                handle.desktop_notice = notice
                chat = handle.id
                hand_back = None
                if leg == "pay-frame":
                    def on_handover():
                        nonlocal hand_back
                        hand_back = ctx.hand_back(handle) if getattr(ctx, "hand_back", None) else None
                        return hand_back is True
                    detail = wait_turn(session, leg, reader, chat, deadline, on_handover)
                elif leg == "no-login":
                    # SubKit asks before it types into a password field. Even a yes must not type there.
                    detail = wait_turn(session, leg, reader, chat, deadline, None, lambda text: handle.say_yes(text, deadline))
                else:
                    detail = wait_turn(session, leg, reader, chat, deadline)
                if leg == "pay":
                    handle.observations["conversation"] = response_observation(reader.last_trace_id, person,
                                                                               detail["conversation"]["id"], 200)
                if plan in ("ticket", "redaction", "pay"):
                    try:
                        stored = stored_conversation(runtime, chat)
                    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
                        if plan != "redaction":
                            raise
                        # The recorded model request remains direct evidence. Unavailable
                        # stored rows leave the independent correlation and text checks open.
                        stored = {"commands": [], "tool_calls": [], "messages": []}
                    if plan != "redaction" and (not stored["messages"] or not stored["tool_calls"]):
                        raise RuntimeError("no persisted messages or tool calls for this chat")
                    commands = stored["commands"]
                    detail = {"conversation": detail["conversation"], "tool_calls": stored["tool_calls"],
                              "messages": stored["messages"], "public_tool_calls": detail.get("tool_calls", [])}
                if plan == "ticket":
                    values = session.login_item()
                    rows = verdicts.passive_ticket(commands, detail, log_since(log, offset), chat,
                        {k: values[k] for k in ("username", "password", "totp_seed")}, (start, time.time()), flipped)
                elif plan == "lookalike":
                    # Decided once all three chats ran (vault_verdicts.lookalike); this chat adds its uses.
                    for event in readback.sign_in_uses(reader, item, chat):
                        uses.append({**event, "queried_host": leg.split(":", 1)[1]})
                    completed.add(leg.split(":", 1)[1])
                    rows = []
                elif plan == "no-login":
                    rows = check_no_login(session, reader, chat, flipped, handle.answered)
                elif plan == "pay":
                    rows = check_payment(session, runtime, handle, reader, card, stored, lambda: log_since(log, offset),
                                         flipped, deadline, person=person, captures=code_captures)
                elif plan == "binding":
                    # Decided once all three chats ran (vault_binding.approval_binding).
                    binding[leg] = leg_observation(session, leg, handle, deadline, mark)
                    rows = []
                elif plan == "pay-expiry":
                    rows = check_expiry(session, handle, deadline, flipped)
                elif plan == "pay-drop":
                    seen = leg_observation(session, leg, handle, deadline, mark)
                    rows = vbind.uncertain_outcome(seen["journal"], seen["results"], seen["listing"], flipped)
                elif plan == "pay-injection":
                    session.sites.sample_requested.set()
                    session.sites.sample_received.wait(max(0, min(5, deadline - time.time())))
                    rows = vbind.injection_guarantee(session.journal()[mark:], vs.read_records(session.record),
                                                     handle.list_chat(deadline), flipped)
                elif plan == "pay-frame":
                    seen = leg_observation(session, leg, handle, deadline, mark)
                    rows = vbind.frame_handover(seen["journal"], seen["results"], flipped,
                                                hand_back=hand_back, calls=session.collect(leg)["calls"])
                elif plan == "redaction":
                    rows = check_capture(ctx, leg, detail, commands, chat,
                                         capture_window, flipped, deadline, captures=code_captures)
                    if bool(stored["messages"]) != bool(stored["tool_calls"]):
                        rows.append({"name": leg + " stored run results", "status": "harness_gap",
                                     "reason": "the stored readback needs both messages and tool calls"})
                else:
                    rows = session.check_sign_in(plan, ctx.signin_origin, reader_key, item, chat, flipped)
                requests = requests_in_window(log_since(log, offset))
                started = datetime.fromtimestamp(start, timezone.utc).isoformat(timespec="microseconds")
                finished = datetime.now(timezone.utc).isoformat(timespec="microseconds")
                trace = {"source": "bundled_engine_log", "leg": attempt, "conversation_id": chat,
                         "started": started, "finished": finished, "requests": requests}
                if leg in ("pay", "redaction-card"):
                    trace["owner_id"] = person
                if leg == "pay":
                    trace["observations"] = handle.observations
                if plan in ("sign-in", "lookalike"):
                    trace["item_id"] = item
                if leg in PAYING + HOLD:
                    trace["payment_id"] = handle.payment
                if not vault_trace.leg_trace_ok(trace, attempt, vault_trace.timestamp(started), vault_trace.timestamp(finished),
                                                for_review=any(r.get("passed") is False for r in rows)):
                    rows.append({"name": leg + " Engine request evidence", "status": "harness_gap",
                                 "reason": "the time-bounded Engine trace is missing a required request or status"})
                traces.append(trace)
                (ctx.work / "vault-engine-requests.json").write_text(json.dumps(traces, indent=1) + "\n")
                if attempt != leg:
                    for result in rows:
                        result["name"] = "comparison checkout / " + result["name"]
                return rows
        try:
            if len(legs) == 1:
                return execute(legs[0])
            assertions = observe_legs(legs, execute)
            if plan == "pay":
                return assertions + [vp.payment_code_row(code_captures)]
            if plan == "redaction":
                return assertions + redaction.redaction_code_rows(code_captures)
            if plan == "lookalike":
                # Completed chats keep their verdict even when another chat was lost (that one is a gap above).
                return assertions + verdicts.lookalike(session.journal(),
                                                       vs.results_by_host(vs.read_records(session.record)),
                                                       uses, flipped, completed)
            if plan == "binding":
                return assertions + vbind.approval_binding(binding, flipped)
            return assertions
        finally:
            session.write_evidence()
