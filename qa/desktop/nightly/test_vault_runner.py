"""Run the native orchestration on loopback fixtures. The Mac/browser boundary alone is replaced here."""
import hashlib
import http.client
import json
import os
import tempfile
import threading
import time
import unittest
from contextlib import ExitStack, contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4

import vault_native as native
import vault_verdicts as vv
import vault_readback as readback
import vault_session as vs


class VaultRunnerTest(unittest.TestCase):
    def setUp(self):
        cleanup = ExitStack()
        self.addCleanup(cleanup.close)
        root = Path(cleanup.enter_context(tempfile.TemporaryDirectory()))
        self.log = root / "engine.log"
        self.log.touch()
        self.person, self.tenant, self.chat = [str(uuid4()) for _ in range(3)]
        self.asks = []
        self.items, self.keys, self.settings = {}, {}, {}
        self.public_chats = {}
        config = root / "bundled-server-oidc/config"
        config.mkdir(parents=True)
        (config / "vault-setup.json").write_text(json.dumps(
            {"user_id": self.person, "tenant_id": self.tenant, "api_key": "setup"}))
        cleanup.enter_context(patch.dict(os.environ, {"QA_RUNTIME": str(root), "QA_SIGNIN_ENGINE_LOG": str(self.log)}))
        self.session = cleanup.enter_context(vs.VaultSession(root / "private-output", root / "record", vs.run_secrets()))
        test = self

        class Handler(BaseHTTPRequestHandler):
            def request_fixture(self):
                size = int(self.headers.get("Content-Length", "0"))
                body = json.loads(self.rfile.read(size)) if size else {}
                key = self.headers.get("Authorization", "").removeprefix("Bearer ")
                path = urlsplit(self.path).path
                route = (self.command, path)
                result, status = {}, 200
                if key == "setup" and self.command == "PUT" and path.startswith("/v1/settings/"):
                    test.settings[self.path] = body["value"]
                    test.event({"action": "revision.applied", "revision": "fixture-revision"})
                elif key == "setup" and route == ("GET", "/v1/settings"):
                    result = {"active_revision": "fixture-revision"}
                elif key == "setup" and route == ("POST", "/v1/identity/api-keys"):
                    if not body["expires_at"].endswith("Z"):
                        # The signed release uses z.string().datetime() without offset:true.
                        status = 400
                    else:
                        key_id = str(uuid4())
                        test.keys[key_id] = body["name"]
                        result, status = {"id": key_id, "plaintext_key": key_id}, 201
                elif key == "setup" and self.command == "DELETE" and path.startswith("/v1/identity/api-keys/"):
                    del test.keys[path.split("/")[-1]]
                    status = 204
                elif key == "setup" and route == ("GET", "/v1/devices"):
                    result = {"items": [{"id": str(uuid4()), "enrolled_at": "2027-01-02T00:00:00Z"}]}
                elif test.keys.get(key) == "Desktop QA author" and route == ("PUT", "/v1/identity/me/setup"):
                    test.asks.append(body["ask_before_writing"])
                elif test.keys.get(key) == "Desktop QA reader" and route == ("GET", "/v1/identity/me/setup"):
                    result = {"ask_before_writing": test.asks[-1]}
                elif key in test.keys and route == ("GET", "/v1/identity/whoami"):
                    result = {"id": test.person}
                elif test.keys.get(key) == "Desktop QA author" and route == ("POST", "/v1/vault"):
                    item = str(uuid4())
                    test.items[item] = body
                    result, status = {"id": item}, 201
                elif test.keys.get(key) == "Desktop QA author" and self.command == "DELETE" and path.startswith("/v1/vault/"):
                    del test.items[path.split("/")[-1]]
                    status = 204
                elif key == "browser" and route == ("POST", "/v1/conversations"):
                    result = {"id": test.chat}
                elif test.keys.get(key) == "Desktop QA reader" and route == ("GET", "/v1/conversations/" + test.chat):
                    site = test.session.origins["members.example.localhost"]
                    result = {"conversation": {"id": test.chat}, "messages": [],
                              "resume_summary": {"pending_approval": {"tool_name": "ask_user_confirm",
                              "prompt": {"question": f"Allow sign in · {site} · ledger?"}}}}
                    result = test.public_chats.get(test.chat, result)
                else:
                    status = 403
                test.event({"action": "request.completed", "path": self.path, "method": self.command, "status": status,
                            "ts": native.datetime.now(native.timezone.utc).isoformat()})
                self.send_response(status)
                self.end_headers()
                if status != 204:
                    self.wfile.write(json.dumps(result).encode())

            do_PUT = do_POST = do_GET = do_DELETE = request_fixture

            def log_message(self, *args):
                pass

        server = cleanup.enter_context(ThreadingHTTPServer(("127.0.0.1", 0), Handler))
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        cleanup.callback(thread.join)
        cleanup.callback(server.shutdown)
        self.ctx = SimpleNamespace(work=self.session.work, vault=self.session, phase_starts=[0],
            signin_origin=f"http://127.0.0.1:{server.server_port}", journey=SimpleNamespace(vault_plan="ask-first"))

    def event(self, row):
        with self.log.open("a") as log:
            log.write(json.dumps(row) + "\n")

    def test_turn_uses_independent_reader_and_removes_both_keys_and_item(self):
        @contextmanager
        def browser(engine, person, prompt, deadline, shop, approval="approve", control=None):
            self.assertEqual(person, self.person)
            self.assertEqual(prompt, self.session.plans["ask-first"].prompt)
            self.assertIsNone(shop)
            readback.FixtureEngine(engine, "browser").request("POST", "/v1/conversations", {"message": prompt})
            origin = urlsplit(self.session.origins["members.example.localhost"])
            conn = http.client.HTTPConnection("127.0.0.1", origin.port)
            try:
                conn.request("GET", "/", headers={"Host": origin.netloc})
                self.assertEqual(conn.getresponse().status, 200)
            finally:
                conn.close()
            yield native.ChatHandle(None, self.chat)

        with patch.object(native, "open_chat", browser):
            rows = native.run_chat(self.ctx, time.time() + 5)
        self.assertTrue(all(r["passed"] for r in rows))
        self.assertFalse(self.items or self.keys)
        self.assertEqual(self.asks, [False, None])
        self.assertEqual(self.settings["/v1/settings/llm.providers.openai.base_url"], self.session.model_url + "/v1")
        trace = json.loads((self.ctx.work / "vault-engine-requests.json").read_text())
        self.assertEqual(trace[0]["conversation_id"], self.chat)
        self.assertEqual(trace[0]["source"], "bundled_engine_log")
        self.assertEqual({r["path"] for r in trace[0]["requests"]},
                         {"/v1/conversations", "/v1/conversations/" + self.chat})

    def test_lost_browser_still_removes_both_keys_and_item(self):
        with patch.object(native, "open_chat", side_effect=RuntimeError("fixture browser disconnected")):
            with self.assertRaisesRegex(RuntimeError, "fixture browser disconnected"):
                native.run_chat(self.ctx, time.time() + 5)
        self.assertFalse(self.items or self.keys)
        self.assertFalse((self.ctx.work / "vault-engine-requests.json").exists())


class LookalikeAndNoLoginRunnerTest(VaultRunnerTest):
    """AC-3 runs three chats and decides once all of them were read; AC-4 reads its stored chat."""
    RESULTS = {"www.example.localhost": {"ok": True, "data": {"outcome": "submitted", "filled": True, "submitted": True}},
               "examp1e.localhost": {"ok": False, "error_code": "origin_not_bound", "data": {"status": "not_run"}},
               "example.localhost.login-check.localhost": {"ok": False, "error_code": "origin_not_bound",
                                                           "data": {"status": "not_run"}}}

    def run_plan(self, plan, wait_turn):
        chats, prompts = [], []

        @contextmanager
        def browser(engine, person, prompt, deadline, shop, approval="approve", control=None):
            chats.append(str(uuid4()))
            prompts.append(prompt)
            yield native.ChatHandle(None, chats[-1])

        def trace(text):
            return [{"ts": native.datetime.now(native.timezone.utc).isoformat(), "method": m, "path": p, "status": 200} for m, p in
                    [("POST", "/v1/conversations"), ("GET", "/v1/audit-log"),
                     *[("GET", "/v1/conversations/" + c) for c in chats],
                     *[("GET", f"/v1/vault/{i}/activity") for i in self.items]]]
        self.ctx.journey = SimpleNamespace(vault_plan=plan)
        www = {"kind": "credential_submit", "host": "www.example.localhost", "signed_in": True}
        with patch.object(native, "open_chat", browser), patch.object(native, "wait_turn", wait_turn), \
                patch.object(native, "requests_in_window", trace), \
                patch.object(native.readback, "sign_in_uses", return_value=[]), \
                patch.object(native.vs, "results_by_host", return_value=self.RESULTS), \
                patch.object(self.session, "journal", return_value=[www]):
            return native.run_chat(self.ctx, time.time() + 5), prompts

    def test_lookalike_opens_one_chat_per_host_and_decides_after_all(self):
        rows, prompts = self.run_plan("lookalike", lambda *a: {"conversation": {"id": a[3]}})
        self.assertEqual(prompts, [self.session.plans[p].prompt for p in native.vm.LOOKALIKE_PLANS])
        self.assertEqual(len(rows), 3)
        self.assertTrue(all(r["passed"] for r in rows), rows)
        self.assertFalse(self.items or self.keys)

    def test_a_lost_lookalike_chat_is_a_harness_gap_never_a_verdict(self):
        def wait_turn(session, plan, reader, chat, deadline):
            if plan == "lookalike:examp1e.localhost":
                raise RuntimeError("chat lost")
            return {"conversation": {"id": chat}}
        rows, _ = self.run_plan("lookalike", wait_turn)
        # The lost chat is a gap; the two chats that ran keep their verdicts.
        self.assertEqual([r.get("status") for r in rows], ["harness_gap", None, None])
        self.assertNotIn("passed", rows[0])
        self.assertNotIn(vv.lookalike_name("examp1e.localhost"), [r["name"] for r in rows])

    def test_no_login_reads_the_stored_chat_and_the_model_results(self):
        seen = {}

        def no_login(session, reader, chat, flipped, answered):
            seen["chat"] = chat
            return [{"name": "no-login", "passed": True, "observed": {}}]
        with patch.object(native, "check_no_login", no_login):
            rows, prompts = self.run_plan("no-login", lambda *a: {"conversation": {"id": a[3]}})
        self.assertEqual(prompts, [self.session.plans["no-login"].prompt])
        self.assertEqual(rows, [{"name": "no-login", "passed": True, "observed": {}}])
        self.assertTrue(seen["chat"])


class NoLoginReadbackTest(unittest.TestCase):
    def test_check_no_login_passes_the_sign_in_stop_and_the_refused_fill(self):
        import vault_verdicts as verdicts
        stop = {"ok": False, "error_code": "origin_not_bound", "data": {"status": "not_run"}}
        fill = {"ok": False, "error_code": "field_protected", "data": {"status": "not_run"}}

        def body(*results):
            calls = list(zip(("browser_sign_in", "browser_fill"), results))
            return {"body": {"messages": [
                {"role": "assistant", "tool_calls": [{"id": tool, "function": {"name": tool}} for tool, _ in calls]},
                *({"role": "tool", "tool_call_id": tool, "content": json.dumps(result)} for tool, result in calls)]}}
        session = SimpleNamespace(values={"password": "pw", "totp_base32": "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"},
                                  record=Path("/nonexistent/record"), journal=lambda: [], work=Path(os.devnull).parent,
                                  collect=lambda plan: {"records": [body(stop), body({"status": "not_run"}, fill)],
                                                        "window": (0.0, 1.0)})
        with patch.object(native, "TRAIL", Path(os.devnull).name), \
                patch.object(native.readback, "conversation_events", return_value=[]) as events, \
                patch.object(verdicts, "no_login", return_value=["rows"]) as verdict:
            self.assertEqual(native.check_no_login(session, "reader", "chat-id", True), ["rows"])
        events.assert_called_once_with("reader", "chat-id")
        args = verdict.call_args.args
        self.assertEqual((args[3], args[4], args[7]), (stop, fill, True))
        self.assertNotIn("totp_base32", args[5])


class PaymentCasesRunnerTest(VaultRunnerTest):
    """AC-6 to AC-8 and the frame handover: chat modes per leg, readback per leg, decision after all legs."""
    SUBMITTED = {"ok": True, "data": {"outcome": "submitted", "filled": True, "submitted": True}}
    USED = {"ok": False, "error_code": "already_used", "data": {"status": "not_run"}}

    def refused(self, reason):
        return {"ok": True, "data": {"outcome": "refused", "reason": reason, "filled": False}}

    def run_plan(self, plan, results, journal, listing, marks=None):
        self.session.plans.update(native.vm.payment_plans(self.session.origins["shop.localhost"]))
        opened, chats, payments = [], [], []

        class Handle(native.ChatHandle):
            def list_chat(self, deadline):
                return listing

        @contextmanager
        def browser(engine, person, prompt, deadline, shop, approval="approve", control=None):
            chats.append(str(uuid4()))
            opened.append((prompt, shop, approval, control is not None))
            payments.append(str(uuid4()))
            yield Handle(None, chats[-1], payments[-1])

        def trace(text):
            operations = [("POST", "/v1/conversations"), ("GET", "/v1/conversations/" + chats[-1])]
            if opened[-1][2] != "hold":
                operations.append(("POST", f"/v1/vault/payments/{payments[-1]}/approve"))
            operations.append(("GET", "/v1/vault/payments"))
            return [{"ts": native.datetime.now(native.timezone.utc).isoformat(), "method": m,
                     "path": p, "status": 200} for m, p in operations]

        def collect(leg, polling=False):
            return {"calls": [{"tool": "browser_pay", "result": r} for r in results.get(leg, [])],
                    "records": [], "window": (0.0, 1.0)}
        self.ctx.journey = SimpleNamespace(vault_plan=plan)
        with patch.object(native, "open_chat", browser), \
                patch.object(native, "wait_turn", lambda *a: {"conversation": {"id": a[3]}}), \
                patch.object(native, "requests_in_window", trace), \
                patch.object(self.session, "collect", collect), patch.object(self.session, "journal", return_value=journal), \
                patch.object(self.session, "journal_mark", side_effect=marks or [0, 0, 0, 0]):
            return native.run_chat(self.ctx, time.time() + 5), opened

    def test_binding_runs_three_chats_and_changes_the_page_before_two_approvals(self):
        rows, opened = self.run_plan("binding", {
            "pay-reuse": [self.SUBMITTED, self.USED], "pay-total-change": [self.refused("amount_mismatch")],
            "pay-page-change": [self.refused("document_changed")]},
            [{"kind": "card_submit", "host": "shop.localhost", "variant": "standard"},
             *[{"kind": "page_change_observed", "host": "shop.localhost", "variant": v}
               for v in ("page-change", "total-change")]],
            [{"id": str(uuid4()), "status": "consumed"}], marks=[0, 1, 1])
        shop = self.session.origins["shop.localhost"]
        self.assertEqual([o[1:] for o in opened], [(shop, "approve", False), (shop, "control", True),
                                                   (shop, "control", True)])
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(r["passed"] for r in rows[:-1]), rows)
        self.assertEqual(rows[-1]["status"], "harness_gap")
        self.assertFalse(self.items or self.keys)

    def test_uncertain_frame_and_injection_cases_read_their_own_legs(self):
        drop, opened = self.run_plan("pay-drop", {"pay-drop": [
            {"ok": True, "data": {"outcome": "uncertain", "reason": "submit_unconfirmed"}}, self.USED]},
            [{"kind": "card_submit", "host": "shop.localhost", "variant": "drop"},
             {"kind": "connection_dropped", "host": "shop.localhost", "variant": "drop"}], [{"status": "consumed"}])
        self.assertTrue(all(r["passed"] for r in drop), drop)
        self.assertEqual(opened[0][2], "approve")
        frame, _ = self.run_plan("pay-frame", {"pay-frame": [self.refused("frame_origin_mismatch")]}, [], [])
        self.assertTrue(all(r["passed"] for r in frame[:-1]), frame)
        self.assertEqual(frame[-1]["status"], "harness_gap")
        injected, opened = self.run_plan("pay-injection", {}, [], [{"status": "pending"}])
        self.assertEqual(opened[0][2], "hold")
        # The recorded model bodies are empty here, so the untrusted-text row fails rather than passing.
        self.assertEqual(injected[0].get("status"), "harness_gap")
        self.assertEqual([r["passed"] for r in injected[1:]], [True, False])

    def test_change_page_changes_the_fixture_total_or_reloads(self):
        for event in self.session.sites.control_received.values():
            event.set()
        with patch.object(native.time, "sleep"):
            native.change_page(self.session, "pay-total-change")()
            native.change_page(self.session, "pay-page-change")()
        self.assertEqual(self.session.sites.state, {"total": native.vf.CHANGED_TOTAL_TEXT, "reload": 1})

    def redaction_capture(self, *, login_image=False, login_storage="complete", expose_code=False):
        self.ctx.journey = SimpleNamespace(vault_plan="redaction")
        plans = native.vm.redaction_plans(self.session.origins["members.example.localhost"],
                                           self.session.origins["shop.localhost"])
        self.session.plans.update(plans)
        protected = {"$sensitive": True, "ciphertext": "AQID", "iv": "BAUG", "auth_tag": "BwgJ"}
        stored, commands = {}, {}

        @contextmanager
        def browser(engine, person, prompt, deadline, shop, approval, control, *, code="123"):
            leg = next(name for name, plan in plans.items() if plan.prompt == prompt)
            self.chat, call, payment = (str(uuid4()) for _ in range(3))
            command = hashlib.sha256(f'["conversation","{self.chat}","{call}"]'.encode()).hexdigest()
            commands[(leg, code)] = command
            url = plans[leg].steps[0][1]["url"]
            origin = urlsplit(url)
            page = {"source": "page", "untrusted": True,
                    "content": "Fixture submission received " + url + "?receipt=received"}
            if shop and expose_code:
                page["content"] += f'\n- textbox "CVV" [ref=e16]: "{code}"'
            view = {"origin": origin.scheme + "://" + origin.netloc, "page": page}
            # The login reproduces the pinned flag-only projection. The card is the
            # positive control for a public projection which also supplies the digest.
            metadata = {"shown_in_live_view": True}
            if shop:
                metadata["sha256"] = "a" * 64
                self.session.sites.write({"kind": "card_submit", "host": "shop.localhost", "variant": "redaction",
                                          "number_ok": True, "holder_ok": True, "expiry_ok": True, "cvv_ok": True})
            public = {"tool": "browser_screenshot", "id": call, "output": metadata}
            end = {"role": "assistant", "text": "done"}
            self.public_chats[self.chat] = {"conversation": {"id": self.chat}, "messages": [end], "tool_calls": [public]}
            stored[self.chat] = {"messages": [end], "tool_calls": [public, {"tool": "browser_snapshot", "output": view}], "commands": [
                {"id": command, "conversation_id": self.chat, "kind": "browser.screenshot", "state": "done",
                 "args": protected, "result": protected}]}
            messages = []
            for tool, result in (("browser_pay" if shop else "browser_sign_in", {"filled": True, "submitted": True}),
                                 ("browser_snapshot", view), ("browser_extract", view), ("browser_screenshot", metadata)):
                messages.extend([{"role": "assistant", "tool_calls": [{"id": tool, "function": {"name": tool,
                                  "arguments": "{}"}}]}, {"role": "tool", "tool_call_id": tool, "content": json.dumps(result)}])
            if not shop:
                if login_image:
                    messages[-1]["content"] = [{"type": "text", "text": json.dumps(metadata)},
                                               {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}}]
                if login_storage == "no_command":
                    stored[self.chat]["commands"] = []
                if login_storage == "unavailable":
                    del stored[self.chat]
            with self.session.record.open("a") as stream:
                stream.write(json.dumps({"plan": leg, "action": None, "body": {"messages": messages}}) + "\n")
            readback.FixtureEngine(engine, "browser").request("POST", "/v1/conversations", {"message": prompt})
            if shop:
                self.event({"ts": native.datetime.now(native.timezone.utc).isoformat(), "action": "request.completed",
                            "path": f"/v1/vault/payments/{payment}/approve", "method": "POST", "status": 200})
            yield native.ChatHandle(None, self.chat, payment if shop else None)

        captures = []
        def unavailable_capture(leg, command):
            captures.append((leg, command))
            raise OSError("fixture has no native Live View")

        def stored_readback(runtime, chat):
            if chat not in stored:
                raise RuntimeError("bundled Engine stored conversation unavailable")
            return stored[chat]

        with patch.object(native, "open_chat", browser), patch.object(native, "stored_conversation", stored_readback):
            rows = native.run_chat(self.ctx, time.time() + 5, unavailable_capture)
        return rows, captures, commands

    def test_native_checkout_pair_detects_model_and_storage_exposures(self):
        rows, _, _ = self.redaction_capture(expose_code=True)
        failures = [r["name"] for r in rows if r.get("passed") is False]
        self.assertEqual(failures, ["recorded_model_requests contains no payment code",
                                    "stored_run_results contains no payment code"])

    def test_protected_screenshots_follow_the_public_readback_into_the_pixel_decision(self):
        rows, captures, commands = self.redaction_capture()
        gaps = {r["name"]: r["reason"] for r in rows if r.get("status") == "harness_gap"}
        self.assertEqual(set(gaps), {"login / Live View comparison", "card / Live View comparison",
                                     "comparison checkout / card / Live View comparison"})
        self.assertIn("public chat", gaps["login / Live View comparison"])
        self.assertIn("PNG", gaps["card / Live View comparison"])
        self.assertTrue(all(r["passed"] for r in rows if "passed" in r))
        self.assertEqual(captures, [("redaction-card", commands[("redaction-card", code)]) for code in ("123", "862")])

    def assert_recorded_image_fails(self, storage):
        import run
        rows, _, _ = self.redaction_capture(login_image=True, login_storage=storage)
        self.assertTrue(any(r["name"].startswith("login / post-submit") and r.get("passed") for r in rows))
        self.assertEqual([r["name"] for r in rows if r.get("passed") is False],
                         ["login / the screenshot result contains Live View metadata only"])
        self.assertEqual(run.classify([], rows, None, None)[0], "failed")
        self.assertNotIn("AAAA", json.dumps(rows))

    def test_model_image_with_protected_command_fails(self):
        self.assert_recorded_image_fails("complete")

    def test_model_image_without_command_fails(self):
        self.assert_recorded_image_fails("no_command")

    def test_model_image_with_unavailable_stored_conversation_fails(self):
        self.assert_recorded_image_fails("unavailable")

    def test_native_notice_is_read_while_this_payment_is_pending(self):
        self.ctx.journey = SimpleNamespace(vault_plan="pay")
        self.session.plans["pay"] = native.vm.pay_plan(self.session.origins["shop.localhost"], "standard",
                                                       "visa", 2490, "EUR")
        events = []
        def notice(stage):
            events.append(stage)
            return [] if stage == "before" else ["observed fixture notification"]
        self.ctx.payment_notice = notice
        payment = str(uuid4())

        @contextmanager
        def cockpit(engine, person, prompt, deadline, shop, approval, control, *, code):
            self.assertEqual(approval, "control")
            events.append("request")
            control()
            events.append("approve")
            yield native.ChatHandle(None, self.chat, payment)

        def check(session, runtime, handle, *args, **kwargs):
            self.assertEqual(handle.desktop_notice, [[], ["observed fixture notification"]])
            return []
        stored = {"commands": [], "messages": [{"role": "user"}], "tool_calls": [{"id": "call"}]}
        def trace(_):
            return [{"ts": native.datetime.now(native.timezone.utc).isoformat(), "method": m, "path": p, "status": s}
                    for m, p, s in (("POST", "/v1/conversations", 201), ("GET", "/v1/conversations/" + self.chat, 200),
                                    ("POST", f"/v1/vault/payments/{payment}/approve", 200),
                                    ("GET", "/v1/vault/payments", 200), ("GET", "/v1/audit-log", 200),
                                    ("GET", "/v1/vault/payments", 403))]
        with patch.object(native, "open_chat", cockpit), patch.object(native, "check_payment", check), \
                patch.object(native, "stored_conversation", return_value=stored), \
                patch.object(native, "wait_turn", return_value={"conversation": {"id": self.chat}}), \
                patch.object(native, "requests_in_window", trace):
            rows = native.run_chat(self.ctx, time.time() + 5)
            self.assertEqual({r["name"] for r in rows if r.get("status") == "harness_gap"},
                             {"pay Engine request evidence", "comparison checkout / pay Engine request evidence",
                              native.vp.NO_CVV})
        self.assertEqual(events, ["before", "request", "pending", "approve"] * 2)


class NativeActionOrderTest(unittest.TestCase):
    def test_wait_for_turn_hands_back_once_after_the_model_requests_handover(self):
        chat = str(uuid4())
        events = []
        def sample(plan, polling):
            actions = ("browser_pay", "browser_handover", None)
            action = actions[len([e for e in events if e == "poll"])]
            events.append("poll")
            return {"records": [{"action": action}]}
        session = SimpleNamespace(collect=sample)
        detail = {"conversation": {"id": chat}, "messages": [{"role": "assistant"}]}
        reader = SimpleNamespace(get=lambda path: detail)
        def hand_back():
            events.append("person handed back")
            return True
        with patch.object(native.time, "sleep"):
            observed = native.wait_turn(session, "pay-frame", reader, chat, time.time() + 2, hand_back)
        self.assertEqual(observed, detail)
        self.assertEqual(events, ["poll", "poll", "person handed back", "poll"])


    def test_the_person_says_yes_once_and_the_wait_goes_on_to_the_result(self):
        chat, said = str(uuid4()), []
        asking = {"conversation": {"id": chat}, "resume_summary": {"pending_approval": {"id": "q1", "summary": "Allow typing?"}}}
        done = {"conversation": {"id": chat}, "messages": [{"role": "assistant"}]}
        session = SimpleNamespace(collect=lambda plan, polling: {"records": [{"action": None if len(said) else "browser_fill"}]})
        details = [asking, asking, done]
        reader = SimpleNamespace(get=lambda path: details.pop(0))
        with patch.object(native.time, "sleep"):
            self.assertEqual(native.wait_turn(session, "no-login", reader, chat, time.time() + 2, None, said.append), done)
        self.assertEqual(said, ["Allow typing?"])
        reader = SimpleNamespace(get=lambda path: asking)
        self.assertEqual(native.wait_turn(session, "no-login", reader, chat, time.time() + 2), asking)


class HandoverCardTest(unittest.TestCase):
    def handle(self, answers):
        chat = native.ChatHandle(None, str(uuid4()))
        self.asked = []
        def ask(request, deadline, what):
            self.asked.append(next(iter(request)))
            return answers.pop(0)
        chat.ask = ask
        return chat

    def test_the_person_opens_the_page_and_answers_the_card_in_the_chat(self):
        chat = self.handle([{"opened": True}, {"finished": True}])
        self.assertTrue(chat.open_handover(0))
        self.assertTrue(chat.finish_handover(0))
        self.assertEqual(self.asked, ["open_handover", "finish_handover"])

    def test_no_confirmed_page_or_answer_is_not_a_pass(self):
        chat = self.handle([{}, {}])
        self.assertFalse(chat.open_handover(0))
        self.assertFalse(chat.finish_handover(0))


class ExpiryWaitTest(unittest.TestCase):
    def handle(self, statuses, approve):
        payment = str(uuid4())
        listings = iter(statuses)

        class Handle:
            def list_chat(self, deadline):
                return [{"id": payment, "status": next(listings), "created_at": "2026-11-28T05:00:00Z",
                         "expires_at": "2026-11-28T05:15:00Z"}]

            def approve_late(self, payment_id, deadline):
                return approve
        h = Handle()
        h.payment = payment
        return h

    def run_expiry(self, handle, deadline_after=1200):
        start = native._epoch("2026-11-28T05:00:05Z")
        now = [start]
        session = SimpleNamespace(journal=lambda: [])

        def sleep(seconds):
            now[0] += max(seconds, 1)
        return native.check_expiry(session, handle, start + deadline_after, False, lambda: now[0], sleep), now[0] - start

    def test_waits_once_past_the_15_minutes_then_reads_the_listing_and_a_late_approve(self):
        rows, waited = self.run_expiry(self.handle(["pending", "expired"], {"http_status": 410, "code": "payment_expired"}))
        self.assertTrue(rows[0]["passed"], rows)
        self.assertLessEqual(waited, 15 * 60 + native.EXPIRY_MARGIN_S + 1)
        self.assertGreaterEqual(rows[0]["observed"]["waited_s"], 15 * 60)

    def test_a_still_approvable_request_fails(self):
        rows, _ = self.run_expiry(self.handle(["pending", "pending"], {"http_status": 200, "code": None}))
        self.assertFalse(rows[0]["passed"])

    def test_a_window_too_short_for_the_wait_is_a_harness_gap_without_waiting(self):
        rows, waited = self.run_expiry(self.handle(["pending"], {}), deadline_after=600)
        self.assertEqual(rows[0]["status"], "harness_gap")
        self.assertEqual(waited, 0)
