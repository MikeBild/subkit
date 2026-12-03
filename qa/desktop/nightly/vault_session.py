"""QA-16: one vault journey's local fixtures: the fixture sites, the scripted model and their readback.

The runner wraps a vault journey in a VaultSession. It starts the fixture sites (vault_fixtures) for every
fixture host and the recording model (vault_model) with the sign-in plans for the session's origins, gives
the journey the origins, the model URL and the `POST /v1/vault` body of the login, and collects the second
channels after the run.

Privacy: the model-request record can hold a leaked value when the product is wrong, so it lives in a private
folder outside the evidence folder and is deleted when the session ends. The evidence folder gets the fixture
journal (booleans and field names only) and `vault-scan.json` (hit counts by name, never a value).
"""
from __future__ import annotations

from contextlib import ExitStack
from datetime import datetime, timezone
import json
import secrets as random
import shutil
import time
from pathlib import Path

import vault_browser as vb
import vault_fixtures as vf
import vault_model as vm
import vault_redaction as redaction
import vault_readback as readback
import vault_verdicts as verdicts

LOGIN_NAME = "ledger"
RECORD = "model-requests.jsonl"
JOURNAL = "fixture-journal.jsonl"
SCAN = "vault-scan.json"


def run_secrets() -> dict:
    """Synthetic values of one run (spec: Safety and test data); the password is new every run."""
    return {"username": f"qa-ledger-{random.token_hex(3)}", "password": f"pw-QA-{random.token_urlsafe(12)}",
            "totp_base32": vb.TOTP_BASE32, "card_number": vb.TEST_CARDS[0]["number"], "cvv": vb.CVV,
            "year": datetime.now(timezone.utc).year + 3, "holder": "Synthetic QA Holder"}


def read_records(path: Path, *, polling=False) -> list[dict]:
    if not path.exists():
        return []
    data = path.read_bytes()
    if polling and not data.endswith(b"\n"):
        data = data.rpartition(b"\n")[0]
    return [json.loads(line) for line in data.splitlines() if line.strip()]


def _last_body(records) -> dict:
    return (records[-1].get("body") or {}) if records else {}


def results_by_host(records) -> dict:
    """The browser_sign_in result of each `lookalike:<host>` plan, from its newest recorded request."""
    found = {}
    for record in records:
        name = str(record.get("plan") or "")
        if not name.startswith("lookalike:"):
            continue
        for call in vm.tool_calls(record.get("body") or {}):
            if call["tool"] == "browser_sign_in" and call["result"] is not None:
                found[name.split(":", 1)[1]] = call["result"]
    return found


def scan_secrets(values: dict, window) -> dict:
    """Every value a scan looks for: the login, the window's one-time codes, the card number and the CVV."""
    found = {"username": values.get("username"), "password": values.get("password"),
             "totp_seed": values.get("totp_base32"), "card_number": values.get("card_number"),
             "iban": vb.EXAMPLE_IBAN, "cvv": values.get("cvv")}
    key = vb.base32_key(values.get("totp_base32") or vb.TOTP_BASE32)
    start, end = window
    for step in range(int(start) // 30 - 1, int(end) // 30 + 2):
        found[f"code_{step}"] = vb.totp(key, step * 30)
    return {k: v for k, v in found.items() if v}


class VaultSession:
    def __init__(self, work: Path, private: Path, values: dict, cert=None, key=None, port=0, bind="127.0.0.1",
                 plans_for=None):
        self.work, self.private = Path(work).resolve(), Path(private).resolve()
        if self.private == self.work or self.work in self.private.parents or self.private in self.work.parents:
            raise ValueError("the private record and evidence require separate directories")
        self.values = dict(values)
        self.cert, self.key, self.port, self.bind = cert, key, port, bind
        self.plans_for = plans_for or (lambda origins: vm.sign_in_plans(origins, LOGIN_NAME))
        self.sites = self.model = None
        self.origins: dict = {}
        self.plans: dict = {}
        self.record_start = self.checkout_start = 0
        self.started = None

    @property
    def record(self) -> Path:
        return self.private / RECORD

    @property
    def model_url(self) -> str:
        return f"http://127.0.0.1:{self.model.server_address[1]}"

    def __enter__(self):
        self.work.mkdir(parents=True, exist_ok=True)
        self.private.mkdir(mode=0o700, parents=True, exist_ok=False)
        with ExitStack() as setup:
            setup.callback(shutil.rmtree, self.private)
            self.sites = vf.FixtureSites(self.work / JOURNAL, self.values, cert=self.cert, key=self.key,
                                         port=self.port, bind=self.bind)
            self.sites.start()
            setup.callback(self.sites.stop)
            self.origins = {host: self.sites.origin(host) for host in vb.FIXTURE_HOSTS}
            self.plans = self.plans_for(self.origins)
            self.model = vm.serve(self.record, self.plans)
            setup.callback(self.model.server_close)
            setup.callback(self.model.shutdown)
            self.started = time.time()
            self.cleanup = setup.pop_all()
        return self

    def __exit__(self, *exc):
        self.cleanup.close()
        self.model = None

    def login_item(self) -> dict:
        """`POST /v1/vault` body of the login (VaultCreateBody, apps/engine/src/api/operations/vault.ts):
        “Only me” (`person`), production (the environment browser_sign_in looks up), the login origin and the
        members site's own origin, the RFC 6238 test key."""
        return {"kind": "login", "name": LOGIN_NAME, "scope": "person", "environment": "prod",
                "username": self.values["username"], "password": self.values["password"],
                "totp_seed": self.values["totp_base32"],
                "origins": [self.origins["example.localhost"], self.origins["members.example.localhost"]]}

    def card_item(self):
        return {"kind": "card", "name": "visa", "scope": "person", "environment": "prod",
                "value": {"number": self.values["card_number"], "holder": self.values["holder"],
                          "exp_month": 12, "exp_year": self.values["year"]}}

    def journal(self) -> list[dict]:
        return vf.read_journal(self.work / JOURNAL)

    def journal_mark(self) -> int:
        """Where this chat's own window of the shop journal starts."""
        return len(self.journal())

    def begin_checkout(self, code):
        self.record_start = len(read_records(self.record))
        self.checkout_start = self.journal_mark()
        self.values["cvv"] = self.sites.expected["cvv"] = code

    def checkout_journal(self):
        return self.journal()[self.checkout_start:]

    def collect(self, plan: str, *, polling=False) -> dict:
        records = [r for r in read_records(self.record, polling=polling)[self.record_start:] if r.get("plan") == plan]
        return {"journal": self.journal(), "records": records, "calls": vm.tool_calls(_last_body(records)),
                "window": (self.started, time.time())}

    def check_sign_in(self, plan, engine_origin, reader_key, item_id, conversation_id, flipped=False):
        reader = readback.FixtureEngine(engine_origin, reader_key)
        origin = self.origins["members.example.localhost"]
        if plan == "ask-first":
            events = readback.conversation_events(reader, conversation_id)
            return verdicts.ask_first(self.journal(), events, origin, LOGIN_NAME, flipped)
        if plan != "sign-in":
            raise ValueError("unknown members site sign-in plan")
        uses = readback.sign_in_uses(reader, item_id, conversation_id)
        secrets = {"username": self.values["username"], "password": self.values["password"], "totp_seed": self.values["totp_base32"]}
        return verdicts.sign_in(self.journal(), read_records(self.record), secrets, uses, origin,
                                (self.started, time.time()), flipped)

    def inspect_screenshot(self, plan, detail, commands, chat, captures=None):
        values = scan_secrets(self.values, (self.started, time.time()))
        if plan == "redaction-login":
            values.pop("cvv", None)  # No approval has supplied a payment code in the sign-in chat.
        return redaction.inspect_capture(read_records(self.record)[self.record_start:], detail, commands, chat, values,
                                         plan=plan, captures=captures)

    def write_evidence(self) -> list[dict]:
        """Scan the private record and the journal; write only counts to the evidence folder."""
        window = (self.started, time.time())
        found = scan_secrets(self.values, window)
        found.pop("cvv", None)  # Checkout code evidence comes from the paired comparisons.
        # Recorder timestamps belong to the harness. Scan the entire payload the model actually received.
        bodies = [r["body"] for r in read_records(self.record)]
        rows = [vb.scan_evidence("model_requests", bodies, found),
                vb.scan_evidence("fixture_journal", self.journal(), found)]
        for row, source in zip(rows, ("recording_model_fixture", "website_fixture")):
            row["source"] = source
            hits = {}
            for name, count in row["hits"].items():
                label = "code" if name.startswith("code_") else name
                hits[label] = hits.get(label, 0) + count
            row["hits"] = hits
            row["names"] = sorted({"code" if k.startswith("code_") else k for k in row["names"]})
        (self.work / SCAN).write_text(json.dumps(rows, indent=1) + "\n")
        return rows
