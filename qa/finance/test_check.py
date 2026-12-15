"""Offline CSV contract checks with an independent, nonempty connection and region."""
import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class UsageCsv(unittest.TestCase):
    def replay(self, version="v14.12.1", columns=12, change=None, locale="en-US"):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "release.json").write_text(json.dumps({"tag": version}))
            stamp = "2026-11-23T12:00:00Z"
            stored, groups = [], []
            label = "KI-Verbindungs-ID" if locale == "de-DE" else "AI connection ID"
            header = ["field"] * 10 + [label, "Region"]
            with (root / "usage.csv").open("w", newline="") as stream:
                writer = csv.writer(stream)
                writer.writerow(header[:columns])
                for model, priced in [('qa, "quoted" model', False), ("qa-zero", True)]:
                    stored.append(dict(created_at=stamp, model=model, prompt_tokens=1, completion_tokens=2))
                    key = dict(model=model, connection="test-connection", region="test-region")
                    bucket = dict(ts=stamp, calls=1, tokens=dict(prompt=1, completion=2),
                                  cost=dict(amount=0, unpriced_calls=int(not priced)))
                    groups.append(dict(key=key, buckets=[bucket]))
                    cells = [stamp[:13], "Chat", model, 1, 1, 2, 0, 0,
                             "0" if priced else "", "EUR" if priced else "", "test-connection", "test-region"]
                    if change is not None:
                        cells[change] = "incorrect"
                    writer.writerow(cells[:columns])
            query = {"from": "2026-11-22T23:30:00.000Z", "to": "2026-11-23T23:30:00.000Z",
                     "bucket": "hour", "group_by": "flow,model,connection,region" if columns == 12 else "flow,model"}
            totals = dict(calls=dict(total=2), tokens=dict(prompt=2, completion=4))
            row = dict(window="24h", locale=locale, export_query=dict(query=query), evidence_file="usage.csv",
                       aggregate=dict(totals=totals, cost=dict(amount=0, unpriced_calls=1)),
                       grouped=dict(groups=groups, cost=dict(currency="EUR")),
                       ui=dict(technical="Input tokens 2 Output tokens 4", calls="2", cost="€0.00 Calls without a price: 1"))
            (root / "usage.json").write_text(json.dumps(dict(stored=stored, windows=[row])))
            return subprocess.run([sys.executable, Path(__file__).with_name("check.py"), root],
                                  capture_output=True, text=True, check=False)

    def test_versions(self):
        for result in (self.replay(), self.replay(locale="de-DE"), self.replay("v13.4.0", 10)):
            self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("12-column CSV", self.replay(columns=10).stderr)

    def test_dimensions(self):
        for index in (10, 11):
            result = self.replay(change=index)
            self.assertEqual(result.returncode, 1)
            self.assertIn("CSV vs grouped API buckets", result.stdout)


if __name__ == "__main__":
    unittest.main()
