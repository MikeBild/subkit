#!/usr/bin/env python3
"""Linux-only regression tests for the post-sign-in device-binding gate."""

import importlib.util
from pathlib import Path
import unittest

MODULE = Path(__file__).with_name("device-binding-after-signin.py")
spec = importlib.util.spec_from_file_location("device_binding", MODULE)
module = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(module)

HEX = "a" * 64
OTHER = "b" * 64


def fixtures():
    state = {
        "origin": "http://127.0.0.1:32123",
        "profilePathSha256": HEX,
        "expectedWorkspaceSha256": HEX,
        "baselineAtNs": 1,
        "callbackAtNs": 2,
        "relaunchAtNs": 3,
        "challenge": "fixture-challenge",
        "callbackRecord": {
            "installationSha256": HEX,
            "profileIdSha256": HEX,
        },
    }
    receipt = {
        "status": "passed",
        "authenticatedWorkspaceReadbackVerified": True,
    }
    readback = {
        "status": "verified",
        "httpStatus": 200,
        "origin": state["origin"],
        "profilePathSha256": HEX,
        "profileIdSha256": HEX,
        "installationSha256": HEX,
        "workspaceSha256": HEX,
        "actorSha256": HEX,
        "challenge": state["challenge"],
        "observedAtNs": 4,
        "request": {
            "method": "GET",
            "path_class": "cockpit_installation_bootstrap",
            "fresh_request_count": 1,
        },
    }
    inventory = {"status": "observed", "matchingDesktopInstallationCount": 1}
    return receipt, state, readback, inventory


class DeviceBindingGateTest(unittest.TestCase):
    def test_exact_signed_profile_and_fresh_cockpit_readback_passes(self):
        status, reason, metadata = module.assess(*fixtures())
        self.assertEqual((status, reason), ("passed", None))
        self.assertEqual(metadata["freshRequestCount"], 1)

    def test_wrong_installation_fails_closed(self):
        receipt, state, readback, inventory = fixtures()
        readback["installationSha256"] = OTHER
        self.assertEqual(
            module.assess(receipt, state, readback, inventory)[:2],
            ("inconclusive", "server_readback_not_bound_to_signed_desktop_profile"),
        )

    def test_stale_or_non_cockpit_readback_fails_closed(self):
        receipt, state, readback, inventory = fixtures()
        readback["request"]["path_class"] = "other"
        self.assertEqual(
            module.assess(receipt, state, readback, inventory)[:2],
            ("inconclusive", "fresh_cockpit_request_not_observed"),
        )
        receipt, state, readback, inventory = fixtures()
        readback["observedAtNs"] = state["relaunchAtNs"]
        self.assertEqual(
            module.assess(receipt, state, readback)[:2],
            ("inconclusive", "device_binding_readback_not_fresh_after_relaunch"),
        )

    def test_missing_browser_inventory_is_inconclusive(self):
        receipt, state, readback, _ = fixtures()
        self.assertEqual(
            module.assess(receipt, state, readback)[:2],
            ("inconclusive", "browser_device_inventory_not_observed"),
        )

    def test_missing_normal_login_is_not_product_failure(self):
        _, state, readback, inventory = fixtures()
        self.assertEqual(
            module.assess(None, state, readback, inventory)[:2],
            ("inconclusive", "normal_visible_signin_not_verified"),
        )


if __name__ == "__main__":
    unittest.main()
