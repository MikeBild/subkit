"""Self-test for check-engine-log.py with synthetic logs only (no product, no Docker)."""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("checker", Path(__file__).with_name("check-engine-log.py"))
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)

WINDOW = {"started_at": "2026-11-24T10:00:00.000Z", "finished_at": "2026-11-24T10:05:00.000Z"}


def claim(operation, method, path, status, at):
    return {"surface": "http", "operation": operation, "method": method, "path": path, "status": status,
            "started_at": at, "finished_at": at}


def event(method, path, status, ts, action="request.completed"):
    return {"ts": ts, "action": action, "method": method, "path": path, "status": status}


class CheckEngineLog(unittest.TestCase):
    def test_matching_claim_is_verified(self):
        result = checker.check([event("POST", "/v1/intake/items", 201, "2026-11-24T10:01:00.500Z")],
                               {"window": WINDOW, "status": "failed",
                                "engineClaims": [claim("collect clip", "POST", "/v1/intake/items", 201,
                                                       "2026-11-24T10:01:00.000Z")]})
        self.assertTrue(result["verified"])

    def test_status_mismatch_fails(self):
        result = checker.check([event("POST", "/v1/intake/items", 500, "2026-11-24T10:01:00.500Z")],
                               {"window": WINDOW, "status": "failed",
                                "engineClaims": [claim("collect clip", "POST", "/v1/intake/items", 201,
                                                       "2026-11-24T10:01:00.000Z")]})
        self.assertFalse(result["verified"])
        self.assertEqual(len(result["unmatched"]), 1)

    def test_event_outside_run_window_fails(self):
        result = checker.check([event("GET", "/v1/categories", 200, "2026-11-24T09:00:00.000Z")],
                               {"window": WINDOW, "status": "failed",
                                "engineClaims": [claim("connection check", "GET", "/v1/categories", 200,
                                                       "2026-11-24T09:00:00.000Z")]})
        self.assertFalse(result["verified"])

    def test_one_event_cannot_satisfy_two_claims(self):
        at = "2026-11-24T10:02:00.000Z"
        result = checker.check([event("GET", "/v1/categories", 200, at)],
                               {"window": WINDOW, "status": "failed",
                                "engineClaims": [claim("connection check", "GET", "/v1/categories", 200, at)] * 2})
        self.assertFalse(result["verified"])

    def test_passed_journey_needs_every_required_operation(self):
        at = "2026-11-24T10:02:00.000Z"
        result = checker.check([event("GET", "/v1/categories", 200, at)],
                               {"window": WINDOW, "status": "passed",
                                "engineClaims": [claim("connection check", "GET", "/v1/categories", 200, at)]})
        self.assertFalse(result["verified"])
        self.assertIn("collect clip", result["missing_required_operations"])

    def test_missing_window_fails(self):
        self.assertFalse(checker.check([], {"engineClaims": []})["verified"])


if __name__ == "__main__":
    unittest.main()
