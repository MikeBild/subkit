#!/usr/bin/env python3
"""Unit tests for desktop-personal-on-installs-browser (QA-14476). They never launch SubKit."""
import json
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import journeys  # noqa: E402
import personal_browser as pb  # noqa: E402
import run  # noqa: E402

ID = "desktop-personal-on-installs-browser"
SINCE = 1_800_000_000.0  # 2027-01-15T08:00:00Z


def device(personal=("browser",), sites=0, enrolled="2027-01-15T08:00:05Z", device_id="d-new"):
    return {"id": device_id, "enrolled_at": enrolled, "online": True,
            "capabilities": {"personal": list(personal)},
            "allowance_counts": {"folder": 0, "site": sites, "app": 0, "keep_out": 0}}


def readback(*devices):
    items = list(devices)
    return {"items": items, "device": pb.this_device(items, SINCE)}


INSTALLED = {"root_exists": True, "chrome_dirs": ["browser/browser/chrome-158.0.1"], "leftover_downloads": []}
NO_SITES = {"personal_enabled": True, "sites": []}


def passed(assertions):
    return {a["name"]: a.get("passed") for a in assertions}


class VerdictTest(unittest.TestCase):
    def test_installed_with_zero_sites_and_reported_browser_passes(self):
        result = passed(pb.verdicts(readback(device()), INSTALLED, NO_SITES))
        self.assertEqual(set(result.values()), {True})

    def test_missing_runtime_fails_the_install(self):
        result = passed(pb.verdicts(readback(device()), {**INSTALLED, "chrome_dirs": []}, NO_SITES))
        self.assertFalse(result[pb.INSTALLED_NAME])

    def test_an_unfinished_download_fails_the_install(self):
        result = passed(pb.verdicts(readback(device()), {**INSTALLED, "leftover_downloads": ["browser/chrome-download.zip"]},
                                    NO_SITES))
        self.assertFalse(result[pb.INSTALLED_NAME])

    def test_a_device_without_browser_for_personal_use_fails(self):
        result = passed(pb.verdicts(readback(device(personal=("files",))), INSTALLED, NO_SITES))
        self.assertFalse(result[pb.REPORTED_NAME])

    def test_an_allowed_website_fails_on_disk_or_on_the_device(self):
        self.assertFalse(passed(pb.verdicts(readback(device(sites=1)), INSTALLED, NO_SITES))[pb.NO_SITE_NAME])
        on_disk = {"sites": [{"origin": "https://shop.example"}]}
        self.assertFalse(passed(pb.verdicts(readback(device()), INSTALLED, on_disk))[pb.NO_SITE_NAME])
        self.assertFalse(passed(pb.verdicts(readback(device()), INSTALLED, None))[pb.NO_SITE_NAME])

    def test_an_unreadable_api_is_a_harness_gap_not_a_pass(self):
        for value in (None, {"items": None, "device": None}):
            rows = pb.verdicts(value, INSTALLED, NO_SITES)
            self.assertEqual([r.get("status") for r in rows[1:]], ["harness_gap", "harness_gap"])
            self.assertIsNone(rows[1]["passed"])

    def test_only_a_device_enrolled_during_the_journey_counts(self):
        old = device(enrolled="2027-01-14T08:00:00Z", device_id="d-old")
        self.assertIsNone(pb.this_device([old], SINCE))
        rows = pb.verdicts(readback(old), INSTALLED, NO_SITES)
        self.assertEqual(rows[2].get("status"), "harness_gap")
        newer = device(enrolled="2027-01-15T08:01:00Z", device_id="d-newer")
        self.assertEqual(pb.this_device([old, device(), newer], SINCE)["id"], "d-newer")


class InstalledBrowserTest(unittest.TestCase):
    def test_reads_chrome_directories_with_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            profile = Path(tmp)
            self.assertEqual(pb.installed_browser(profile)["chrome_dirs"], [])
            empty = profile / "browser/browser/chrome-158.0.1"
            empty.mkdir(parents=True)
            self.assertEqual(pb.installed_browser(profile)["chrome_dirs"], [])
            (empty / "Google Chrome for Testing").write_text("x")
            self.assertEqual(pb.installed_browser(profile)["chrome_dirs"], ["browser/browser/chrome-158.0.1"])


class AwaitDeviceTest(unittest.TestCase):
    def test_polls_until_reported_and_installed(self):
        answers = [[device(personal=())], [device()], [device()]]
        with tempfile.TemporaryDirectory() as tmp:
            profile = Path(tmp)
            chrome = profile / "browser/browser/chrome-1"

            def read(origin, key):
                if len(answers) == 1:
                    chrome.mkdir(parents=True)
                    (chrome / "chrome").write_text("x")
                return answers.pop(0)

            result = pb.await_device("http://x", "k", SINCE, SINCE + 10_000, profile, read=read,
                                     sleep=lambda _s: None, clock=lambda: SINCE)
        self.assertEqual(result["polls"], 3)
        self.assertEqual(result["device"]["id"], "d-new")

    def test_stops_at_the_bound(self):
        result = pb.await_device("http://x", "k", SINCE, SINCE, Path("/nonexistent"), read=lambda o, k: None,
                                 sleep=lambda _s: None, clock=lambda: SINCE + 1)
        self.assertEqual((result["polls"], result["items"], result["device"]), (1, None, None))


class DevicesHttpTest(unittest.TestCase):
    def serve(self, handler):
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}"

    def test_falls_back_to_own_devices_when_all_is_forbidden(self):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):  # noqa: N802
                seen.append((self.path, self.headers.get("authorization")))
                status, body = (403, {"code": "forbidden"}) if "scope=all" in self.path else (200, {"items": [device()]})
                payload = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        items = pb.devices(self.serve(Handler), "key-1")
        self.assertEqual([row["id"] for row in items], ["d-new"])
        self.assertEqual(seen, [("/v1/devices?scope=all", "Bearer key-1"), ("/v1/devices", "Bearer key-1")])

    def test_an_unreachable_engine_reads_nothing(self):
        self.assertIsNone(pb.devices("http://127.0.0.1:9", "key", timeout=1))


class RegistrationTest(unittest.TestCase):
    def test_journey_signs_in_and_reads_the_device_back(self):
        journey = journeys.by_id()[ID]
        self.assertTrue(journey.signin_fixture and journey.device_readback)
        self.assertFalse(journey.vault_plan)
        steps = json.dumps(journey.continuation)
        self.assertIn("Let chat and tasks use this Mac", steps)
        self.assertNotIn('"Add"', steps)

    def test_skipped_without_a_readback_key(self):
        journey = journeys.by_id()[ID]
        env = {"QA_SIGNIN_ORIGIN": "o", "QA_SIGNIN_IDP_ORIGIN": "i", "QA_SIGNIN_ENGINE_LOG": "l", "QA_SIGNIN_DRIVER": "d"}
        with unittest.mock.patch.dict("os.environ", env, clear=True):
            self.assertIn("readback key", run.skip_reason(journey, {}))
        with unittest.mock.patch.dict("os.environ", {**env, "QA_SIGNIN_READBACK_KEY": "k"}, clear=True):
            self.assertIsNone(run.skip_reason(journey, {}))


import unittest.mock  # noqa: E402

if __name__ == "__main__":
    unittest.main()
