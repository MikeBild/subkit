import json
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
