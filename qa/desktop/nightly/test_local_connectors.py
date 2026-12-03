"""AC-4. The macOS runner drives Desktop. These tests exercise its receivers and evidence rules."""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import socket
import ssl
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
import expectations
import journeys
import local_connectors
import receiver
import run

CASE = "desktop-operator-tests-local-http-and-https-connectors"


class LocalConnectorsTest(unittest.TestCase):
    def test_registered_journey_rejects_a_stale_receiver_hit_or_the_wrong_transport(self):
        self.assertIn(CASE, list(journeys.by_id()))
        case = journeys.by_id()[CASE]
        marks = {}
        journal = []
        engine = []
        for n, scheme in enumerate(("http", "https")):
            def stamp(second):
                return f"2026-11-27T12:0{n}:{second:02d}.000Z"

            marks.update({scheme + "_save": stamp(0), scheme + "_test": stamp(5), scheme + "_done": stamp(10)})
            journal.append({"at": stamp(7), "scheme": scheme, "path": "/", "method": "GET", "status": 200})
            engine.extend([
                {"ts": stamp(2), "method": "POST", "path": "/v1/connectors", "status": 201},
                {"ts": stamp(8), "method": "POST", "path": f"/v1/connectors/connector-{n}/test", "status": 200},
            ])
        warning_step = {"ok": True, "label": "local certificate warning", "detail": {
            "found": ["SubKit then accepts any certificate from this local server. Use this only for a server you run yourself."]}}
        ctx = SimpleNamespace(captures=marks, journal=journal, local_engine=engine,
                              transcripts=[{"steps": [warning_step]}])
        with patch.dict(os.environ, {"QA_FLIP_EXPECTATION": ""}):
            self.assertTrue(all(a["passed"] for a in case.check(ctx)))
            ctx.transcripts = [{"steps": []}]
            self.assertFalse(all(a["passed"] for a in case.check(ctx)), "no observed warning")
            ctx.transcripts = [{"steps": [warning_step]}]
            for patch_row in ({"at": marks["https_save"]}, {"scheme": "http"}, {"status": 500}, {"path": "/other"}):
                ctx.journal = [journal[0], {**journal[1], **patch_row}]
                self.assertFalse(all(a["passed"] for a in case.check(ctx)), patch_row)
        ctx.journal = journal
        with patch.dict(os.environ, {"QA_FLIP_EXPECTATION": "1"}):
            self.assertEqual(run.classify([{"status": "completed"}], case.check(ctx), None, None)[0], "failed")
        ctx.local_engine = engine[:-1]
        with self.assertRaisesRegex(ValueError, "https.*test"):
            case.check(ctx)

    def test_only_connector_engine_requests_inside_this_run_are_kept(self):
        with tempfile.TemporaryDirectory() as temp:
            log = Path(temp) / "engine.log"
            event = {"action": "request.completed", "ts": "2026-11-27T12:00:00.000Z", "method": "POST",
                     "path": "/cockpit/i/instance/api/v1/connectors/one/test", "status_code": 200,
                     "trace_id": "trace", "execution_id": "exec", "unrelated": "private"}
            log.write_text("\n".join(json.dumps(e) for e in [event, {**event, "path": "/ready"},
                {**event, "ts": "2026-11-26T12:00:00.000Z"}, {**event, "action": "request.started"}]))
            self.assertEqual(local_connectors.engine_requests(log, "2026-11-27", "2026-11-28"),
                             [{"ts": event["ts"], "path": event["path"], "method": "POST",
                               "status": 200, "trace_id": "trace", "execution_id": "exec"}])

    def test_release_chapter_for_a_sparse_source_checkout_is_read_at_the_desktop_commit(self):
        chapter = journeys.LOCAL_SERVERS
        commit = "c" * 40
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for path in (journeys.GUIDE, journeys.COPY, expectations.CONTRACT):
                target = root / path
                target.parent.mkdir(parents=True, exist_ok=True)
                target.touch()
            source = "\n".join(quote for _, _, quote in journeys.by_id()[CASE].basis)
            with patch("urllib.request.urlopen", return_value=io.BytesIO(source.encode())) as fetch:
                self.assertNotIn(CASE, expectations.check(root, commit)["skip"])
            self.assertEqual(fetch.call_count, 1)
            self.assertIn(f"/{commit}/{chapter}", fetch.call_args.args[0])
            with patch("urllib.request.urlopen", side_effect=HTTPError("", 404, "Not Found", {}, None)):
                self.assertIn(CASE, expectations.check(root, commit)["skip"])
            with patch("urllib.request.urlopen", side_effect=HTTPError("", 503, "Unavailable", {}, None)):
                with self.assertRaises(HTTPError):
                    expectations.check(root, commit)

    def test_missing_mkcert_uses_a_digest_checked_private_binary_on_native_macos(self):
        with tempfile.TemporaryDirectory() as tmp:
            private = Path(tmp)
            fixture = b"example binary"
            with patch("local_connectors.shutil.which", return_value=None), \
                 patch("local_connectors.platform.system", return_value="Darwin"), \
                 patch("local_connectors.platform.machine", return_value="arm64"):
                with patch("local_connectors.urlopen", return_value=io.BytesIO(fixture)):
                    with self.assertRaisesRegex(OSError, "digest"):
                        local_connectors.mkcert_binary(private)
                self.assertEqual(list(private.iterdir()), [])
                with patch("local_connectors.urlopen", return_value=io.BytesIO(fixture)), \
                     patch("local_connectors.MKCERT_SHA256", hashlib.sha256(fixture).hexdigest()):
                    tool = Path(local_connectors.mkcert_binary(private))
                self.assertEqual(tool.parent, private)
                self.assertEqual(tool.read_bytes(), fixture)
                self.assertTrue(os.access(tool, os.X_OK))

    @unittest.skipUnless(shutil.which("mkcert"), "requires mkcert for the real TLS handshake")
    def test_mkcert_https_requires_the_fixture_ca_and_teardown_closes_both_ports(self):
        with tempfile.TemporaryDirectory() as temp:
            evidence = Path(temp)
            with local_connectors.serve(evidence) as fixtures:
                http, https, pem = (fixtures[k] for k in ("http_origin", "https_origin", "ca_pem"))
                with urlopen(http, timeout=2) as reply:
                    self.assertEqual(reply.status, 200)
                # The signed app's resolver may prefer either address for localhost.
                for origin in (http, https):
                    with socket.create_connection(("::1", urlsplit(origin).port), timeout=2):
                        pass
                with self.assertRaises(URLError) as err:
                    urlopen(https, timeout=3)
                self.assertIsInstance(err.exception.reason, ssl.SSLCertVerificationError)
                with urlopen(https, context=ssl.create_default_context(cadata=pem), timeout=3) as reply:
                    self.assertEqual(reply.status, 200)
                self.assertEqual([row["scheme"] for row in receiver.read_journal(evidence / "receiver-journal.jsonl")],
                                 ["http", "https"])
            for origin in (http, https):
                with self.assertRaises(URLError):
                    urlopen(origin, timeout=2)
            self.assertEqual([item.name for item in evidence.iterdir()], ["receiver-journal.jsonl"])
