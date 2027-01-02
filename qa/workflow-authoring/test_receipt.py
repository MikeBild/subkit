import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloud"))
from first_party import receipt


class AuthorReceipt(unittest.TestCase):
    def observe(self, stage):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "release.json").write_text(json.dumps({"tag": "v14.12.1"}))
            report = {"release": "v14.12.1", "stoppedAt": stage, "goals": [
                {"id": "workflow-author-cancel-unsaved-step-edit", "status": "passed", "unchanged": True}
            ], "cases": [{"caseId": "error", "message": "private text"}]}
            (root / "observations.json").write_text(json.dumps(report))
            return receipt("workflow-authoring", root, report["release"])

    def test_incomplete(self):
        result = self.observe("editor")
        self.assertNotIn("private text", json.dumps(result))
        self.assertEqual([row["status"] for row in result["cases"]], ["passed", "inconclusive", "inconclusive"])
        self.assertEqual(result["cases"][1]["steps"][0]["actual"], {"stoppedAt": "editor"})
        self.assertTrue(result["cases"][0]["steps"][0]["actual"]["unchanged"])

    def test_unknown(self):
        for value in ("editor private text", ["editor"], None):
            result = self.observe(value)
            self.assertNotIn("private text", json.dumps(result))
            self.assertEqual(result["cases"][2]["steps"][0]["actual"]["stopped_at"], "unknown")
