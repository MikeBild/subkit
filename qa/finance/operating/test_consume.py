"""Replay a synthetic export through the same accounting consumer as the browser."""
import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class UsageExport(unittest.TestCase):
    def replay(self, version="v14.12.1", modern=True, change=None):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "usage.csv"
            header = ["Hour", "Origin", "Model", "AI calls", "Input tokens", "Output tokens",
                      "Cache read", "Cache written", "Cost", "Currency"]
            row = ["2026-12-01T10", "Workflow runs", "alpha", "1", "3", "2", "0", "0", "0.12", "USD"]
            if modern:
                header.extend(["AI connection ID", "Region"])
                row.extend(["example", "west"])
            if change:
                change(header, row)
            with path.open("w", newline="") as stream:
                csv.writer(stream).writerows([header, row])
            api = {"groups": [{"key": {"model": "alpha", "connection": "example", "region": "west"},
                               "buckets": [{"ts": "2026-12-01T10:00:00Z", "calls": 1}]}]}
            return subprocess.run([sys.executable, str(Path(__file__).with_name("consume.py")), str(path), version],
                                  input=json.dumps(api), capture_output=True, text=True)

    def test_valid(self):
        for version, modern in [("v14.12.1", True), ("v13.9.0", False)]:
            result = self.replay(version, modern)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["by_model"]["alpha"]["cost"], "0.12")

    def test_invalid(self):
        self.assertNotEqual(self.replay(modern=False).returncode, 0)
        self.assertNotEqual(self.replay("v13.9.0").returncode, 0)
        for change in (lambda h, r: h.reverse(), lambda h, r: r.pop(),
                       lambda h, r: r.__setitem__(10, "other"), lambda h, r: r.__setitem__(11, "east")):
            self.assertNotEqual(self.replay(change=change).returncode, 0)


if __name__ == "__main__":
    unittest.main()
