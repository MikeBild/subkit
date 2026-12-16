from http.client import IncompleteRead
import json
import os
import runpy
from unittest.mock import patch
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class Observation(unittest.TestCase):
    def replay(self, baseline):
        report = {"release": "v14.12.1", "baseline": baseline, "goals": []}
        with tempfile.TemporaryDirectory() as d:
            source = Path(d) / "support.json"
            source.write_text(json.dumps(report))
            script = Path(__file__).resolve().parents[2] / "cloud/operational_receipt.py"
            raw = subprocess.check_output([sys.executable, str(script), "cli-support", str(source), report["release"]])
            self.assertNotIn(b"private-text", raw)
            cases = json.loads(raw)["cases"]
            self.assertEqual(len(cases), 5)
            self.assertTrue(all(c["status"] == "inconclusive" for c in cases))
            return cases[0]["steps"][0]["actual"]

    def test_interrupted_setup_keeps_original_exit(self):
        def fake_cli(cmd, env, **kwargs):
            args = cmd[1:]
            code = 0
            if "--help" in args:
                text = "status doctor logs diagnostics Exit NDJSON"
            elif args == ["--version"]:
                text = "14.12.1"
            elif args[0] == "login":
                config = Path(env["HOME"]) / ".subkit"
                config.mkdir()
                (config / "config.json").write_text("{}")
                text = ""
            elif args == ["status"]:
                text = "engine_ok"
            elif args == ["doctor", "--json"]:
                code = 2
                text = '{"checks":[{"name":"setup","status":"blocked","detail":"private-text"}]}'
            else:
                self.fail("unexpected CLI operation")
            return subprocess.CompletedProcess(args, code, text, "")

        with tempfile.TemporaryDirectory() as runtime:
            env = dict(QA_RUNTIME=runtime, QA_BASE="http://127.0.0.1:33333",
                       SUBKIT_API_KEY="synthetic", QA_RELEASE_TAG="v14.12.1")
            with patch.dict(os.environ, env), patch("subprocess.run", side_effect=fake_cli), \
                    patch("urllib.request.urlopen", side_effect=IncompleteRead(b"partial")) as probe, \
                    patch.object(sys, "path", sys.path.copy()):
                with self.assertRaises(AssertionError) as raised:
                    runpy.run_path(str(Path(__file__).with_name("journey.py")))
                self.assertEqual(raised.exception.args, (["doctor", "--json"],))
                probe.assert_called_once()
            raw = (Path(runtime) / "evidence/support-cases.json").read_text()
            self.assertNotIn("private-text", raw)
            self.assertEqual(json.loads(raw)["baseline"], {"exit": 2, "checks": {"setup": "blocked"}})

    def test_baseline(self):
        actual = self.replay({"exit": 2, "checks": {"setup": "blocked", "profile": "ok",
                              "private-text": "ok", "config": "private-text"},
                              "sections": {"llm": "blocked", "private-text": "warn"}, "detail": "private-text"})
        self.assertEqual(actual, {"baseline": {"exit": 2, "checks": {"setup": "blocked", "profile": "ok"},
                                               "sections": {"llm": "blocked"}}})

    def test_malformed(self):
        self.assertIsNone(self.replay({"exit": "private-text"}))
        self.assertIsNone(self.replay(None))


if __name__ == "__main__":
    unittest.main()
