#!/usr/bin/env python3
"""Unit tests for the app-ask journeys (QA-14480): desktop-allow-app-from-ask-then-step-runs and
desktop-decline-app-ask-nothing-done. They never launch SubKit."""
import json
import sys
import tempfile
import unittest
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import app_ask as aa  # noqa: E402
import journeys  # noqa: E402
import run  # noqa: E402

ALLOW_ID = "desktop-allow-app-from-ask-then-step-runs"
DECLINE_ID = "desktop-decline-app-ask-nothing-done"
BUNDLE = "com.google.Chrome"
DISPLAY = "Google Chrome"
TEAM = "EQHXZ8M8AV"
PROMPT = aa.prompt("allow", DISPLAY)
COMPUTER_TOOLS = [{"type": "function", "function": {"name": name}} for name in (
    "computer_apps", "computer_snapshot", "computer_press", "browser_open")]


def windows_result(entries):
    """computer_apps as the Engine gives it to the model: the windows as JSON text in an untrusted frame."""
    return {"ok": True, "data": {"windows": {"untrusted": True, "source": "window", "contains_instruction": False,
                                             "content": "⟦untrusted:window⟧\n" + json.dumps(entries) + "\n⟦/untrusted⟧"}}}


TEXTEDIT = {"window_id": "w-7", "bundle_id": "com.apple.TextEdit", "app": "TextEdit", "title": "Notes",
            "focused": False, "view_only": False}
WINDOWS = windows_result([TEXTEDIT, {"window_id": "w-9", "bundle_id": BUNDLE, "app": DISPLAY, "focused": True,
                                     "needs_allowance": True}])


def refusal(status, error_code, message):
    """A refused or failed step as the model receives it (journeys.yml run 50792458198,
    app-ask-model-requests.jsonl): error_code and message sit under data, next to status and nothing_changed."""
    return {"ok": False, "data": {"status": status, "nothing_changed": {"en": "Nothing was changed."},
                                  "error_code": error_code, "message": message, "next_best_actions": []}}


ASKED = refusal("refused", "outside_allowance",
                "This app is not allowed on this device yet. SubKit Desktop asked the person to allow it. "
                "Retry this step once they have. Nothing was sent.")
DENIED = refusal("refused", "outside_allowance",
                 "The person did not allow this app. Do not ask for it again; go on without it. Nothing was sent.")
HELPER_REFUSED = refusal("failed", "helper_action_not_supported", "The app refused the action. Nothing was sent.")
READ = {"ok": True, "data": {"snapshot_id": "s-1", "window": {"id": "w-9", "title": "QA"}, "app": DISPLAY,
                             "tree": "- window \"QA\""}}


def body(*calls, prompt=PROMPT, tools=COMPUTER_TOOLS):
    """A chat completion request: the person's prompt, then (tool, args, result) rounds."""
    messages = [{"role": "system", "content": "You are SubKit."}, {"role": "user", "content": prompt}]
    for index, (name, args, result) in enumerate(calls):
        call_id = f"call_{index}"
        messages.append({"role": "assistant", "content": None, "tool_calls": [
            {"id": call_id, "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}]})
        messages.append({"role": "tool", "tool_call_id": call_id, "content": json.dumps(result)})
    return {"model": "gpt-4.1-mini", "messages": messages, "tools": tools}


def decide(request, mode="allow"):
    return aa.decide(request, aa.prompt(mode, DISPLAY), mode, BUNDLE)


class ScriptedModelTest(unittest.TestCase):
    def test_lists_the_windows_first(self):
        self.assertEqual(decide(body()), {"name": "computer_apps", "args": {}})

    def test_reads_the_window_of_the_target_app_that_needs_an_allowance(self):
        self.assertEqual(decide(body(("computer_apps", {}, WINDOWS))),
                         {"name": "computer_snapshot", "args": {"window_id": "w-9"}})

    def test_the_chat_retries_the_read_once_after_the_ask(self):
        request = body(("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, ASKED))
        self.assertEqual(decide(request), {"name": "computer_snapshot", "args": {"window_id": "w-9"}})
        twice = body(("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, ASKED),
                     ("computer_snapshot", {"window_id": "w-9"}, ASKED))
        self.assertIsNone(decide(twice))

    def test_a_declined_app_is_never_retried(self):
        request = body(("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, DENIED),
                       prompt=aa.prompt("decline", DISPLAY))
        self.assertIsNone(decide(request, "decline"))

    def test_a_read_window_ends_the_turn(self):
        self.assertIsNone(decide(body(("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, READ))))

    def test_stops_when_the_chat_offers_no_app_tools(self):
        self.assertEqual(decide(body(tools=COMPUTER_TOOLS[3:]))["stop"], "computer_apps_not_offered")

    def test_stops_when_the_target_is_not_listed_as_needing_an_allowance(self):
        listed = windows_result([TEXTEDIT, {"window_id": "w-9", "bundle_id": BUNDLE, "app": DISPLAY, "title": "QA",
                                            "focused": True, "view_only": True}])
        self.assertEqual(decide(body(("computer_apps", {}, listed)))["stop"], "target_not_listed")

    def test_another_chat_gets_no_plan(self):
        self.assertIsNone(aa.decide(body(prompt="Hello"), PROMPT, "allow", BUNDLE))

    def test_served_completion_is_recorded(self):
        with tempfile.TemporaryDirectory() as tmp:
            record = Path(tmp) / "model.jsonl"
            server = aa.serve(record, lambda request: decide(request))
            try:
                url = f"http://127.0.0.1:{server.server_address[1]}/v1/chat/completions"
                data = json.dumps(body()).encode()
                with urllib.request.urlopen(urllib.request.Request(url, data, {"content-type": "application/json"})) as r:
                    answer = json.loads(r.read())
            finally:
                server.shutdown()
                server.server_close()
            call = answer["choices"][0]["message"]["tool_calls"][0]["function"]
            self.assertEqual(call["name"], "computer_apps")
            self.assertEqual([row["action"] for row in aa.read_records(record)], ["computer_apps"])


DEVICE = "78e71118-1626-4130-833a-10bf7ab3aad4"


class OwnDeviceTest(unittest.TestCase):
    """journeys.yml run 50774024665: the decline chat claimed no device command while the allow journey's device
    (Chrome already allowed) was still enrolled for the same person; every step names this journey's device."""

    def decide(self, request, mode="allow"):
        return aa.decide(request, aa.prompt(mode, DISPLAY), mode, BUNDLE, DEVICE)

    def test_the_window_listing_names_this_journeys_device(self):
        self.assertEqual(self.decide(body()), {"name": "computer_apps", "args": {"device_id": DEVICE}})

    def test_the_read_and_its_retry_name_this_journeys_device(self):
        listed = body(("computer_apps", {"device_id": DEVICE}, WINDOWS))
        self.assertEqual(self.decide(listed),
                         {"name": "computer_snapshot", "args": {"window_id": "w-9", "device_id": DEVICE}})
        asked = body(("computer_apps", {"device_id": DEVICE}, WINDOWS),
                     ("computer_snapshot", {"window_id": "w-9", "device_id": DEVICE}, ASKED))
        self.assertEqual(self.decide(asked),
                         {"name": "computer_snapshot", "args": {"window_id": "w-9", "device_id": DEVICE}})


def record(request, action=None, stop=None):
    return {"at": 0, "action": action, "stop": stop, "body": request}


# The Engine also sends requests with the person's message that offer no tools and carry no tool rounds
# (`computer_apps_not_offered` in the hosted evidence).
PLAIN = body(tools=[])


class ToolTurnTest(unittest.TestCase):
    """Finding 1 of the acceptance of dee5b0ed4: the summary must come from the request that carries the tool turn."""

    def allow_turn(self):
        return [record(body(), "computer_apps"),
                record(body(("computer_apps", {}, WINDOWS)), "computer_snapshot"),
                record(body(("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, ASKED)),
                       "computer_snapshot")]

    def test_a_request_without_tools_after_the_turn_keeps_its_steps(self):
        records = [*self.allow_turn(), record(PLAIN, stop="computer_apps_not_offered")]
        summary = aa.summarize(records, PROMPT, BUNDLE)
        self.assertTrue(summary["target_listed_needs_allowance"])
        self.assertEqual(summary["target_windows"], ["w-9"])
        self.assertEqual([s["tool"] for s in summary["steps"]], ["computer_apps", "computer_snapshot"])
        self.assertEqual(summary["requests"], 4)

    def test_a_request_without_tools_does_not_end_the_turn(self):
        records = [record(PLAIN, stop="computer_apps_not_offered"), *self.allow_turn(),
                   record(PLAIN, stop="computer_apps_not_offered")]
        self.assertFalse(aa.summarize(records, PROMPT, BUNDLE)["finished"])

    def test_the_turn_ends_when_the_tool_request_gets_no_further_step(self):
        done = record(body(*ALLOW_CALLS))
        summary = aa.summarize([*self.allow_turn(), done, record(PLAIN, stop="computer_apps_not_offered")],
                               PROMPT, BUNDLE)
        self.assertTrue(summary["finished"])
        self.assertEqual([s["tool"] for s in summary["steps"]],
                         ["computer_apps", "computer_snapshot", "computer_snapshot"])
        self.assertEqual(verdicts("allow", {**observation("allow", ALLOW_CALLS), "model": summary}, allowed(CHROME)),
                         {aa.ASK_NAMES: True, aa.STEP_RUNS: True, aa.IDENTITY: False})

    def test_hosted_allow_run_gets_a_verdict_not_a_gap(self):
        records = [*self.allow_turn(), record(body(*ALLOW_CALLS)), record(PLAIN, stop="computer_apps_not_offered"),
                   record(PLAIN, stop="computer_apps_not_offered")]
        obs = {**observation("allow", ALLOW_CALLS, after=1), "model": aa.summarize(records, PROMPT, BUNDLE)}
        self.assertEqual(verdicts("allow", obs, allowed(CHROME)),
                         {aa.ASK_NAMES: True, aa.STEP_RUNS: True, aa.IDENTITY: True})

    def test_a_refused_listing_shows_why_in_the_steps(self):
        refused = refusal("not_run", "choose_device",
                          "Several devices can do this. Name one with device_id. Nothing was changed.")
        records = [record(body(), "computer_apps"),
                   record(body(("computer_apps", {}, refused)), stop="target_not_listed"),
                   record(PLAIN, stop="computer_apps_not_offered")]
        summary = aa.summarize(records, PROMPT, BUNDLE)
        self.assertTrue(summary["finished"])
        self.assertEqual([(s["tool"], s["error_code"]) for s in summary["steps"]], [("computer_apps", "choose_device")])


class ModelEvidenceTest(unittest.TestCase):
    """Finding 2 of the acceptance of dee5b0ed4: the model requests stay in the journey's evidence."""

    def test_each_request_keeps_its_tools_decision_and_tool_results(self):
        records = [record(body(), "computer_apps"),
                   record(body(("computer_apps", {"device_id": DEVICE}, WINDOWS)), stop="target_not_listed"),
                   record(PLAIN, stop="computer_apps_not_offered"),
                   record(body(prompt="Name this chat"), stop="computer_apps_not_offered")]
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "app-ask-model-requests.jsonl"
            aa.write_model_evidence(records, PROMPT, path)
            rows = [json.loads(line) for line in path.read_text().splitlines()]
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[0]["tools"], sorted(t["function"]["name"] for t in COMPUTER_TOOLS))
        self.assertEqual(rows[0]["action"], "computer_apps")
        self.assertEqual(rows[1]["stop"], "target_not_listed")
        self.assertEqual(rows[1]["calls"][0]["tool"], "computer_apps")
        self.assertEqual(rows[1]["calls"][0]["args"], {"device_id": DEVICE})
        self.assertIn("w-9", rows[1]["calls"][0]["result"])
        self.assertEqual(rows[2]["tools"], [])
        self.assertNotIn("messages", json.dumps(rows))

    def test_long_tool_results_are_capped(self):
        long = {"ok": True, "data": {"snapshot_id": "s-1", "tree": "x" * 50_000}}
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "model.jsonl"
            aa.write_model_evidence([record(body(("computer_snapshot", {"window_id": "w-9"}, long)))], PROMPT, path)
            row = json.loads(path.read_text())
        self.assertLessEqual(len(row["calls"][0]["result"]), aa.EVIDENCE_RESULT_CHARS + 40)
        self.assertTrue(row["calls"][0]["truncated"])


class HostedRunTest(unittest.TestCase):
    """`run` against a simulated Engine that sends the requests of the hosted allow run 50774024665: requests without
    tools between the tool rounds, and the retried read only after the ask is answered."""

    def test_run_waits_for_the_tool_turn_names_its_device_and_keeps_the_requests(self):
        import contextlib
        import os
        import threading
        import time
        import uuid
        from unittest import mock

        def post(url, request):
            data = json.dumps(request).encode()
            with urllib.request.urlopen(urllib.request.Request(url, data, {"content-type": "application/json"})) as r:
                message = json.loads(r.read())["choices"][0]["message"]
            call = (message.get("tool_calls") or [{}])[0].get("function")
            return (call["name"], json.loads(call["arguments"])) if call else None

        answered = threading.Event()
        named = []

        def engine(url):
            # The Engine's view of the turn: each tool call gets the device's answer for it.
            results = [WINDOWS, ASKED, READ]
            rounds = []
            post(url, PLAIN)
            while True:
                step = post(url, body(*rounds))
                if step is None:
                    return
                named.append(step[1].get("device_id"))
                if len(rounds) == 2:
                    post(url, PLAIN)  # the request that ended the old wait early
                    answered.wait(10)  # the retried read waits on the person's answer
                rounds.append((step[0], step[1], results[len(rounds)]))

        @contextlib.contextmanager
        def open_chat(origin, person, wanted, deadline, **options):
            thread = threading.Thread(target=engine, args=(seen["url"] + "/v1/chat/completions",), daemon=True)
            thread.start()
            yield type("Chat", (), {"id": "chat-1"})()
            thread.join(15)

        def desktop_steps(directory, steps, limit=45):
            time.sleep(0.1)
            answered.set()
            return {"status": "completed", "captures": {"ask_texts": [f"Allow SubKit to use “{DISPLAY}”?"]}}

        seen = {}
        counts = iter([{"device_id": DEVICE, "app": 0}] + [{"device_id": DEVICE, "app": 1}] * 5)
        with tempfile.TemporaryDirectory() as work:
            ctx = type("Ctx", (), {"signin_origin": "http://127.0.0.1:1", "nonce": "n", "work": Path(work),
                                   "phase_starts": [0.0], "read_json": staticmethod(lambda name: {"apps": []})})()
            env = {"QA_SIGNIN_READBACK_KEY": "key", "QA_RUNTIME": work, "QA_SIGNIN_ENGINE_LOG": f"{work}/engine.log"}
            engine_api = type("Engine", (), {"get": staticmethod(
                lambda path: {"kind": "user", "id": str(uuid.uuid4()), "tenant_id": str(uuid.uuid4())})})()
            # The harness's own waits (window settle, polling) are cut short; the order of events stays real.
            quick = type("Clock", (), {"time": staticmethod(time.time),
                                       "sleep": staticmethod(lambda seconds: time.sleep(min(seconds, 0.02)))})()
            with mock.patch.dict(os.environ, env), mock.patch.object(aa, "time", quick), \
                    mock.patch.object(aa, "identity", return_value={"bundle_id": BUNDLE, "display": DISPLAY,
                                                                    "team_id": TEAM}), \
                    mock.patch.object(aa, "open_target", return_value=mock.Mock(poll=lambda: 0)), \
                    mock.patch.object(aa, "app_counts", side_effect=lambda *args: next(counts)):
                obs = aa.run(ctx, "allow", desktop_steps, time.time() + 45,
                             engine_factory=lambda origin, key: engine_api, open_chat=open_chat,
                             configure_model=lambda engine, tenant, url, log, deadline: seen.update(url=url))
            evidence = [json.loads(line) for line in (Path(work) / "app-ask-model-requests.jsonl").read_text().splitlines()]
        self.assertEqual(named, [DEVICE, DEVICE, DEVICE])
        self.assertEqual(obs["device_id"], DEVICE)
        self.assertEqual([s["tool"] for s in obs["model"]["steps"]],
                         ["computer_apps", "computer_snapshot", "computer_snapshot"])
        self.assertTrue(obs["model"]["finished"])
        self.assertEqual(len(evidence), 6)
        self.assertEqual(verdicts("allow", obs, allowed(CHROME)),
                         {aa.ASK_NAMES: True, aa.STEP_RUNS: True, aa.IDENTITY: True})


def summary(*calls, mode="allow"):
    return aa.summarize([{"body": body(*calls, prompt=aa.prompt(mode, DISPLAY)), "action": None, "stop": None}],
                        aa.prompt(mode, DISPLAY), BUNDLE)


def observation(mode, calls, *, ask=True, pressed=True, before=0, after=None, texts=None):
    return {"target": {"bundle_id": BUNDLE, "display": DISPLAY, "team_id": TEAM},
            "ask": {"seen": ask, "texts": texts if texts is not None else
                    ([f"Allow SubKit to use “{DISPLAY}”?", "Allow", "Don’t allow"] if ask else []),
                    "answered": pressed},
            "model": summary(*calls, mode=mode),
            "devices": {"before": {"app": before}, "after": {"app": before if after is None else after}}}


def allowed(*entries):
    return {"personal_enabled": True, "apps": list(entries)}


CHROME = {"bundle_id": BUNDLE, "team_id": TEAM, "display": DISPLAY, "added_at": "2027-01-15T08:01:00.000Z"}
ALLOW_CALLS = (("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, ASKED),
               ("computer_snapshot", {"window_id": "w-9"}, READ))
DECLINE_CALLS = (("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, DENIED))


def verdicts(mode, obs, allowances):
    return {a["name"]: a.get("passed") for a in aa.verdicts(mode, obs, allowances)}


class ResultShapeTest(unittest.TestCase):
    """Finding 1 of the acceptance of c26386fbb: the model receives error_code and message under data."""

    def test_the_refusal_is_read_where_the_model_receives_it(self):
        view = aa.result_view(json.dumps(HELPER_REFUSED))
        self.assertEqual((view["ok"], view["status"], view["error_code"], view["message"]),
                         (False, "failed", "helper_action_not_supported",
                          "The app refused the action. Nothing was sent."))
        self.assertTrue(view["nothing_changed"])
        self.assertFalse(view["read"])

    def test_a_top_level_refusal_is_still_read(self):
        flat = {"ok": False, "error_code": "outside_allowance", "message": "Nothing was sent.",
                "data": {"status": "refused", "nothing_changed": {"en": "Nothing was changed."}}}
        view = aa.result_view(json.dumps(flat))
        self.assertEqual((view["error_code"], view["message"]), ("outside_allowance", "Nothing was sent."))

    def test_the_chat_retries_after_the_asked_refusal_in_the_hosted_shape(self):
        request = body(("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, ASKED))
        self.assertEqual(decide(request), {"name": "computer_snapshot", "args": {"window_id": "w-9"}})

    def test_a_failed_read_after_allow_records_the_observed_refusal(self):
        calls = (("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, HELPER_REFUSED))
        assertion = next(a for a in aa.verdicts("allow", observation("allow", calls, after=1), allowed(CHROME))
                         if a["name"] == aa.STEP_RUNS)
        self.assertFalse(assertion["passed"])
        self.assertIn("helper_action_not_supported", json.dumps(assertion))
        self.assertIn("The app refused the action.", json.dumps(assertion))


class AllowVerdictTest(unittest.TestCase):
    def test_named_ask_read_window_and_signed_identity_pass(self):
        result = verdicts("allow", observation("allow", ALLOW_CALLS, after=1), allowed(CHROME))
        self.assertEqual(set(result), {aa.ASK_NAMES, aa.STEP_RUNS, aa.IDENTITY})
        self.assertEqual(set(result.values()), {True})

    def test_the_read_in_the_same_step_after_allow_also_runs(self):
        calls = (("computer_apps", {}, WINDOWS), ("computer_snapshot", {"window_id": "w-9"}, READ))
        self.assertTrue(verdicts("allow", observation("allow", calls, after=1), allowed(CHROME))[aa.STEP_RUNS])

    def test_an_ask_without_the_app_name_fails(self):
        obs = observation("allow", ALLOW_CALLS, after=1, texts=["Allow SubKit to use this app?", "Allow"])
        self.assertFalse(verdicts("allow", obs, allowed(CHROME))[aa.ASK_NAMES])

    def test_no_ask_fails_the_named_ask(self):
        obs = observation("allow", ALLOW_CALLS, ask=False, pressed=False, after=1)
        self.assertFalse(verdicts("allow", obs, allowed(CHROME))[aa.ASK_NAMES])

    def test_a_retried_step_that_stays_refused_fails(self):
        calls = ALLOW_CALLS[:2] + (("computer_snapshot", {"window_id": "w-9"}, ASKED),)
        self.assertFalse(verdicts("allow", observation("allow", calls, after=1), allowed(CHROME))[aa.STEP_RUNS])

    def test_a_missing_or_different_team_id_fails_the_identity(self):
        obs = observation("allow", ALLOW_CALLS, after=1)
        self.assertFalse(verdicts("allow", obs, allowed({**CHROME, "team_id": None}))[aa.IDENTITY])
        self.assertFalse(verdicts("allow", obs, allowed({**CHROME, "team_id": "ABCDE12345"}))[aa.IDENTITY])
        self.assertFalse(verdicts("allow", obs, allowed())[aa.IDENTITY])

    def test_the_device_must_report_the_added_app(self):
        self.assertFalse(verdicts("allow", observation("allow", ALLOW_CALLS, after=0), allowed(CHROME))[aa.IDENTITY])

    def test_unreadable_devices_are_a_harness_gap_not_a_pass(self):
        obs = {**observation("allow", ALLOW_CALLS, after=1), "devices": {"before": None, "after": None}}
        self.assertIsNone(verdicts("allow", obs, allowed(CHROME))[aa.IDENTITY])

    def test_no_app_tools_offered_is_a_harness_gap(self):
        obs = observation("allow", ())
        obs["model"]["computer_offered"] = False
        assertions = aa.verdicts("allow", obs, allowed())
        self.assertTrue(all(a.get("status") == "harness_gap" for a in assertions))
        self.assertEqual(run.classify([{"status": "completed"}], assertions, None, None)[0], "inconclusive")


class DeclineVerdictTest(unittest.TestCase):
    def test_declined_app_not_added_and_nothing_sent_pass(self):
        result = verdicts("decline", observation("decline", DECLINE_CALLS), allowed())
        self.assertEqual(set(result), {aa.DECLINE_ASKED, aa.NOT_ADDED, aa.NOTHING_SENT})
        self.assertEqual(set(result.values()), {True})

    def test_an_added_app_fails_on_disk_or_on_the_device(self):
        self.assertFalse(verdicts("decline", observation("decline", DECLINE_CALLS), allowed(CHROME))[aa.NOT_ADDED])
        self.assertFalse(verdicts("decline", observation("decline", DECLINE_CALLS, after=1), allowed())[aa.NOT_ADDED])

    def test_a_window_read_after_decline_fails_nothing_sent(self):
        calls = DECLINE_CALLS[:1] + (("computer_snapshot", {"window_id": "w-9"}, READ),)
        self.assertFalse(verdicts("decline", observation("decline", calls), allowed())[aa.NOTHING_SENT])

    def test_a_refusal_without_nothing_changed_fails_nothing_sent(self):
        loose = {**DENIED, "data": {"status": "refused"}}
        calls = DECLINE_CALLS[:1] + (("computer_snapshot", {"window_id": "w-9"}, loose),)
        self.assertFalse(verdicts("decline", observation("decline", calls), allowed())[aa.NOTHING_SENT])

    def test_no_ask_to_decline_fails(self):
        obs = observation("decline", DECLINE_CALLS, ask=False, pressed=False)
        self.assertFalse(verdicts("decline", obs, allowed())[aa.DECLINE_ASKED])

    def test_a_harness_error_is_a_gap_for_every_criterion(self):
        assertions = aa.verdicts("decline", {"error": "Cockpit did not open a chat"}, allowed())
        self.assertEqual({a.get("status") for a in assertions}, {"harness_gap"})
        self.assertEqual(len(assertions), 3)


class IdentityTest(unittest.TestCase):
    def test_team_id_comes_from_codesign(self):
        text = "Executable=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome\nTeamIdentifier=EQHXZ8M8AV\n"
        self.assertEqual(aa.team_of(text), TEAM)
        self.assertIsNone(aa.team_of("TeamIdentifier=not set\n"))


class FixturePersonTest(unittest.TestCase):
    """The chat opens as the OIDC fixture person; the readback key belongs to the bootstrap system account."""
    PERSON = "11111111-1111-4111-8111-111111111111"
    SYSTEM = "22222222-2222-4222-8222-222222222222"
    TENANT = "33333333-3333-4333-8333-333333333333"

    class Engine:
        def __init__(self, whoami, users):
            self.answers = {"/v1/identity/whoami": whoami, "/v1/identity/users": {"items": users}}

        def get(self, path):
            return self.answers[path.split("?")[0]]

    def resolve(self, whoami, users):
        with tempfile.TemporaryDirectory() as runtime:
            return aa._person(self.Engine(whoami, users), Path(runtime))

    def test_system_account_key_resolves_the_fixture_person_by_email(self):
        whoami = {"id": self.SYSTEM, "kind": "system_account", "tenant_id": self.TENANT}
        users = [{"id": "44444444-4444-4444-8444-444444444444", "email": "someone@example.test"},
                 {"id": self.PERSON, "email": aa.FIXTURE_EMAIL}]
        self.assertEqual(self.resolve(whoami, users), (self.PERSON, self.TENANT))

    def test_user_key_is_the_person_itself(self):
        whoami = {"id": self.PERSON, "kind": "user", "tenant_id": self.TENANT}
        self.assertEqual(self.resolve(whoami, []), (self.PERSON, self.TENANT))

    def test_no_or_several_fixture_users_is_a_harness_error(self):
        whoami = {"id": self.SYSTEM, "kind": "system_account", "tenant_id": self.TENANT}
        with self.assertRaisesRegex(RuntimeError, "fixture person"):
            self.resolve(whoami, [])
        twice = [{"id": self.PERSON, "email": aa.FIXTURE_EMAIL},
                 {"id": "44444444-4444-4444-8444-444444444444", "email": aa.FIXTURE_EMAIL.upper()}]
        with self.assertRaisesRegex(RuntimeError, "fixture person"):
            self.resolve(whoami, twice)

    def test_fixture_email_is_the_one_the_oidc_fixture_signs_in_with(self):
        provider = (Path(__file__).resolve().parents[1] / "oidc-server-fixture/run.sh").read_text()
        self.assertIn(f'EMAIL="{aa.FIXTURE_EMAIL}"', provider)


class ChatDriverTest(unittest.TestCase):
    """journeys.yml run 50748592633: the chat driver never reported the chat, and its stderr was lost."""

    def test_the_app_ask_chat_is_reported_before_its_first_turn_ends(self):
        # The first turn waits on the Desktop's native ask, which the harness answers only after the chat is
        # reported. Waiting for the whole creation stream would deadlock until the 60 s chat timeout.
        with tempfile.TemporaryDirectory() as work:
            options = aa.chat_options(Path(work))
            self.assertIs(options["await_turn"], False)
            self.assertEqual(options["stderr_path"], Path(work) / "app-ask-chat-driver.log")

    def test_a_failing_driver_leaves_its_error_in_the_evidence_and_the_message(self):
        import os
        import time
        import vault_native
        with tempfile.TemporaryDirectory() as work:
            log = Path(work) / "app-ask-chat-driver.log"
            previous = os.environ.get("QA_SIGNIN_IDP_ORIGIN")
            os.environ["QA_SIGNIN_IDP_ORIGIN"] = "http://127.0.0.1:9"
            try:
                with self.assertRaises(RuntimeError) as raised:
                    with vault_native.open_chat("https://not-a-fixture.example", "person", "prompt",
                                                time.time() + 60, await_turn=False, stderr_path=log):
                        self.fail("the driver must refuse a non-fixture origin")
            finally:
                if previous is None:
                    os.environ.pop("QA_SIGNIN_IDP_ORIGIN", None)
                else:
                    os.environ["QA_SIGNIN_IDP_ORIGIN"] = previous
            message = str(raised.exception)
            self.assertTrue(message.startswith("Cockpit did not open a chat for the fixture person"), message)
            self.assertIn("fixture origin required", message)
            self.assertIn("app-ask-chat-driver.log", message)
            self.assertLessEqual(len(message), 200)
            self.assertIn("fixture origin required", log.read_text())


class JourneyTest(unittest.TestCase):
    def test_both_journeys_are_registered_with_the_signin_fixture(self):
        catalog = journeys.by_id()
        self.assertEqual(catalog[ALLOW_ID].app_ask, "allow")
        self.assertEqual(catalog[DECLINE_ID].app_ask, "decline")
        for journey_id in (ALLOW_ID, DECLINE_ID):
            journey = catalog[journey_id]
            self.assertTrue(journey.signin_fixture)
            self.assertIn("Let chat and tasks use this Mac", json.dumps(journey.continuation))

    def test_without_a_readback_key_the_journeys_are_skipped(self):
        catalog = journeys.by_id()
        env = {"QA_SIGNIN_ORIGIN": "http://127.0.0.1:1", "QA_SIGNIN_IDP_ORIGIN": "http://127.0.0.1:2",
               "QA_SIGNIN_ENGINE_LOG": "/tmp/engine.log", "QA_SIGNIN_DRIVER": "/tmp/driver"}
        saved = {k: run.os.environ.get(k) for k in (*env, "QA_SIGNIN_READBACK_KEY")}
        try:
            run.os.environ.update(env)
            run.os.environ.pop("QA_SIGNIN_READBACK_KEY", None)
            self.assertIn("readback key", run.skip_reason(catalog[ALLOW_ID], {}))
        finally:
            for key, value in saved.items():
                if value is None:
                    run.os.environ.pop(key, None)
                else:
                    run.os.environ[key] = value

    def test_the_ask_steps_answer_the_named_dialog(self):
        allow = json.dumps(aa.ask_steps("allow", DISPLAY), ensure_ascii=False)
        decline = json.dumps(aa.ask_steps("decline", DISPLAY), ensure_ascii=False)
        self.assertIn("Allow SubKit to use “Google Chrome”?", allow)
        self.assertIn('"Allow"', allow)
        self.assertIn('"Don’t allow"', decline)


if __name__ == "__main__":
    unittest.main()
