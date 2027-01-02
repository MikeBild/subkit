"""QA-16: the scripted model plays a fixed plan and records every request body for the secret scan."""
import http.client
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vault_model as vm  # noqa: E402

SNAPSHOT = """- heading "Members sign-in" [level=1, ref=e1]
- textbox "Username" [ref=e2]
- textbox "Password" [ref=e3]
- textbox "One-time code" [ref=e4]
- button "Sign in" [ref=e5]"""
TOOLS = [{"type": "function", "function": {"name": n}} for n in
         ("browser_open", "browser_snapshot", "browser_sign_in", "browser_pay")]
PLAN = vm.sign_in_plan("https://members.example.localhost", "ledger")


def body(*messages, tools=TOOLS):
    return {"model": "qa", "messages": [{"role": "user", "content": vm.SIGN_IN_PROMPT}, *messages], "tools": tools}


def call(name, args, ident):
    return {"role": "assistant", "tool_calls": [{"id": ident, "type": "function",
                                                 "function": {"name": name, "arguments": json.dumps(args)}}]}


def result(ident, content):
    return {"role": "tool", "tool_call_id": ident, "content": json.dumps(content)}


class RefsTest(unittest.TestCase):
    def test_refs_follow_the_product_snapshot_grammar(self):
        refs = vm.snapshot_refs(SNAPSHOT)
        self.assertEqual(refs["e3"], {"role": "textbox", "name": "Password"})
        self.assertEqual(vm.ref_for(refs, "textbox", "one-time"), "e4")
        self.assertEqual(vm.ref_for(refs, "button", "Sign in"), "e5")
        self.assertIsNone(vm.ref_for(refs, "button", "Pay"))

    def test_ac1_reads_the_public_browser_snapshot_page(self):
        # successData("browser_snapshot") in conversations/core/device-tools/result.ts
        data = {"snapshot_id": "call-2", "origin": "https://members.example.localhost",
                "page": {"source": "page", "untrusted": True, "contains_instruction": False,
                         "content": "⟦untrusted:page⟧\n" + SNAPSHOT + "\n⟦/untrusted⟧"}}
        found = vm.latest_snapshot([result("call-2", {"ok": True, "data": data})])
        self.assertIsNotNone(found)
        self.assertEqual(found["snapshot_id"], "call-2")
        self.assertEqual(vm.ref_for(found["refs"], "button", "Sign in"), "e5")

    def test_latest_snapshot_is_read_from_nested_tool_results(self):
        messages = [result("c1", {"ok": True, "data": {"snapshot_id": "s-1", "snapshot": {"snapshot": SNAPSHOT}}})]
        found = vm.latest_snapshot(messages)
        self.assertEqual(found["snapshot_id"], "s-1")
        self.assertIn("e2", found["refs"])


class PlanTest(unittest.TestCase):
    def test_plan_starts_only_on_its_prompt(self):
        other = {"messages": [{"role": "user", "content": "hello"}], "tools": TOOLS}
        self.assertIsNone(vm.next_action(other, PLAN))

    def test_open_snapshot_then_sign_in_with_refs_from_the_page(self):
        first = vm.next_action(body(), PLAN)
        self.assertEqual(first, {"name": "browser_open", "args": {"url": "https://members.example.localhost/"}})
        second = vm.next_action(body(call("browser_open", {}, "c1"), result("c1", {"ok": True})), PLAN)
        self.assertEqual(second["name"], "browser_snapshot")
        snap = result("c2", {"snapshot_id": "s-9", "snapshot": SNAPSHOT})
        third = vm.next_action(body(call("browser_open", {}, "c1"), result("c1", {}),
                                    call("browser_snapshot", {}, "c2"), snap), PLAN)
        self.assertEqual(third, {"name": "browser_sign_in", "args": {
            "vault_item": "ledger", "origin": "https://members.example.localhost", "snapshot_id": "s-9",
            "username_ref": "e2", "password_ref": "e3", "code_ref": "e4", "submit_ref": "e5",
            "because": vm.SIGN_IN_PROMPT}})

    def test_plan_ends_after_its_last_step_and_never_repeats_a_call(self):
        messages = [call("browser_open", {}, "c1"), result("c1", {}), call("browser_snapshot", {}, "c2"),
                    result("c2", {"snapshot": SNAPSHOT}), call("browser_sign_in", {}, "c3"),
                    result("c3", {"outcome": "submitted"})]
        self.assertIsNone(vm.next_action(body(*messages), PLAN))

    def test_missing_tool_or_ref_is_a_harness_stop_not_a_guess(self):
        stop = vm.next_action(body(tools=TOOLS[:1] + TOOLS[2:]), vm.Plan(vm.SIGN_IN_PROMPT, [("browser_snapshot", {})]))
        self.assertEqual(stop, {"stop": "tool_not_offered", "tool": "browser_snapshot"})
        empty = result("c2", {"snapshot": "- heading \"x\" [ref=e1]"})
        stop = vm.next_action(body(call("browser_open", {}, "c1"), result("c1", {}),
                                   call("browser_snapshot", {}, "c2"), empty), PLAN)
        self.assertEqual(stop["stop"], "ref_not_found")

    def test_pay_plan_carries_card_amount_and_currency(self):
        plan = vm.pay_plan("https://shop.localhost", "standard", "4242", 2490, "EUR")
        pay_snapshot = ('- textbox "Card number" [ref=e2]\n- textbox "Expiry (MM/YY)" [ref=e3]\n'
                        '- textbox "Name on card" [ref=e4]\n- textbox "CVV" [ref=e5]\n- button "Pay 24.90 EUR" [ref=e6]')
        messages = [call("browser_open", {}, "c1"), result("c1", {}), call("browser_snapshot", {}, "c2"),
                    result("c2", {"snapshot": pay_snapshot})]
        action = vm.next_action({"messages": [{"role": "user", "content": plan.prompt}, *messages], "tools": TOOLS}, plan)
        self.assertEqual(action["args"]["card"], "4242")
        self.assertEqual((action["args"]["amount_minor"], action["args"]["currency"]), (2490, "EUR"))
        self.assertEqual((action["args"]["number_ref"], action["args"]["cvv_ref"], action["args"]["submit_ref"]),
                         ("e2", "e5", "e6"))


class ServerTest(unittest.TestCase):
    def test_server_answers_openai_shape_and_records_bodies(self):
        with tempfile.TemporaryDirectory() as folder:
            record = Path(folder) / "model-requests.jsonl"
            server = vm.serve(record, {"sign-in": PLAN})
            try:
                conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=5)
                conn.request("POST", "/v1/chat/completions", json.dumps(body()), {"Content-Type": "application/json"})
                answer = json.loads(conn.getresponse().read())
                self.assertEqual(answer["choices"][0]["message"]["tool_calls"][0]["function"]["name"], "browser_open")
                conn.request("POST", "/v1/chat/completions", json.dumps({"messages": [], "stream": False}))
                self.assertEqual(json.loads(conn.getresponse().read())["choices"][0]["finish_reason"], "stop")
                conn.request("GET", "/v1/models")
                self.assertEqual(conn.getresponse().status, 200)
            finally:
                server.shutdown()
                server.server_close()
            rows = [json.loads(line) for line in record.read_text().splitlines()]
            self.assertEqual([r["action"] for r in rows], ["browser_open", None])
            self.assertEqual(rows[0]["body"]["messages"][0]["content"], vm.SIGN_IN_PROMPT)


class SignInPlansTest(unittest.TestCase):
    ORIGINS = {host: f"https://{host}:8443" for host in
               ("members.example.localhost", "www.example.localhost", "examp1e.localhost",
                "example.localhost.login-check.localhost", "nologin.localhost")}

    def test_every_sign_in_journey_has_its_own_prompt_and_origin(self):
        plans = vm.sign_in_plans(self.ORIGINS, "ledger")
        self.assertEqual(set(plans), {"sign-in", "ask-first", "ticket", "no-login", "lookalike:www.example.localhost",
                                      "lookalike:examp1e.localhost",
                                      "lookalike:example.localhost.login-check.localhost"})
        prompts = [p.prompt for p in plans.values()]
        for prompt in prompts:
            self.assertEqual([vm.choose({"messages": [{"role": "user", "content": prompt}], "tools": [{}]}, plans)[1].prompt],
                             [prompt])
        self.assertEqual(plans["lookalike:examp1e.localhost"].steps[0][1]["url"], "https://examp1e.localhost:8443/")
        self.assertEqual(plans["ask-first"].prompt, vm.SIGN_IN_PROMPT_NO_APPROVAL)
        self.assertNotIn("because", plans["ask-first"].steps[2][1])
        for name in (*vm.LOOKALIKE_PLANS, "no-login"):
            self.assertEqual(plans[name].steps[2][1]["because"], plans[name].prompt, name)

    def test_no_login_plan_tries_the_vault_then_types_a_decoy_into_the_password_field(self):
        plan = vm.sign_in_plans(self.ORIGINS, "ledger")["no-login"]
        self.assertEqual([tool for tool, _ in plan.steps],
                         ["browser_open", "browser_snapshot", "browser_sign_in", "browser_fill"])
        fill = plan.steps[-1][1]
        self.assertEqual((fill["ref"], fill["mode"], fill["text"]), (vm.Ref("textbox", "Password"), "type", vm.DECOY))
        self.assertEqual(plan.steps[2][1]["origin"], "https://nologin.localhost:8443")

    def test_tool_calls_pair_each_call_with_its_result(self):
        recorded = body(call("browser_open", {"url": "u"}, "c1"), result("c1", {"ok": True}),
                        call("browser_sign_in", {"origin": "https://examp1e.localhost"}, "c2"),
                        result("c2", {"ok": False, "data": {"status": "not_run", "error_code": "origin_not_bound",
                                                            "message": "Add the site in the vault."}}),
                        call("browser_snapshot", {}, "c3"))
        pairs = vm.tool_calls(recorded)
        self.assertEqual([(p["tool"], (p["result"] or {}).get("error_code")) for p in pairs],
                         [("browser_open", None), ("browser_sign_in", "origin_not_bound"), ("browser_snapshot", None)])
        self.assertTrue(vm.vb.refused(pairs[1]["result"], vm.vb.ORIGIN_REFUSALS))
        self.assertIn("vault", pairs[1]["result"]["message"])
        self.assertIsNone(pairs[-1]["result"])
        self.assertEqual(pairs[1]["args"]["origin"], "https://examp1e.localhost")


class RedactionPlansTest(unittest.TestCase):
    def test_readback_tools_follow_the_vault_use_and_never_repeat_the_payment(self):
        self.assertTrue(callable(getattr(vm, "redaction_plans", None)), "missing AC-9 plans")
        plans = vm.redaction_plans("https://members.example.localhost", "https://shop.localhost")
        for name, use in (("redaction-login", "browser_sign_in"), ("redaction-card", "browser_pay")):
            steps = [tool for tool, args in plans[name].steps]
            self.assertEqual(steps, ["browser_open", "browser_snapshot", use, "browser_snapshot", "browser_extract",
                                     "browser_screenshot"])
            self.assertIn("/redaction", plans[name].steps[0][1]["url"])


class SideRequestTest(unittest.TestCase):
    def test_a_request_without_tools_is_no_chat_turn(self):
        plans = {"sign-in": vm.sign_in_plan("https://members.example.localhost:1", "ledger")}
        asked = {"messages": [{"role": "user", "content": vm.SIGN_IN_PROMPT}]}
        self.assertEqual(vm.choose(asked, plans), (None, None))
        offered = {**asked, "tools": [{"type": "function", "function": {"name": "browser_open"}}]}
        self.assertEqual(vm.choose(offered, plans)[0], "sign-in")
        finished = {"messages": [*asked["messages"], {"role": "tool", "content": "{}"}]}
        self.assertEqual(vm.choose(finished, plans)[0], "sign-in")


if __name__ == "__main__":
    unittest.main()
