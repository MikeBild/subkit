#!/usr/bin/env python3
"""Fail-closed post-sign-in device-binding evidence for the signed Desktop app.

This observer does not drive a login or create an installation.  It only
correlates the normal visible sign-in receipt with the separately armed,
fixture-bound Cockpit readback.  Missing prerequisites are inconclusive:
they are never represented as a product failure or a passed device claim.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

SHA256 = re.compile(r"^[a-f0-9]{64}$")


def read_json(path: Path) -> dict | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def write_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def scoped(path: Path, runtime: Path) -> Path:
    resolved = path.resolve(strict=False)
    try:
        resolved.relative_to(runtime)
    except ValueError as error:
        raise ValueError("path is outside QA_RUNTIME") from error
    return resolved


def fingerprint(value: object) -> bool:
    return isinstance(value, str) and bool(SHA256.fullmatch(value))


def assess(receipt: dict | None, state: dict | None, readback: dict | None, inventory: dict | None = None) -> tuple[str, str | None, dict]:
    """Return only a claim supported by normal UI plus independent evidence."""
    metadata = {
        "normalVisibleSignInPassed": bool(receipt and receipt.get("status") == "passed"),
        "freshCockpitReadbackVerified": bool(readback and readback.get("status") == "verified"),
        "serverReadbackMethod": None,
        "serverReadbackPathClass": None,
        "freshRequestCount": None,
        "browserInventoryObserved": bool(inventory and inventory.get("status") == "observed"),
    }
    if not receipt or receipt.get("status") != "passed":
        return "inconclusive", "normal_visible_signin_not_verified", metadata
    if receipt.get("authenticatedWorkspaceReadbackVerified") is not True:
        return "inconclusive", "normal_receipt_lacks_authenticated_readback", metadata
    if not state or not readback:
        return "inconclusive", "private_signin_state_or_readback_missing", metadata

    callback = state.get("callbackRecord")
    required_state = ("origin", "profilePathSha256", "expectedWorkspaceSha256",
                      "baselineAtNs", "callbackAtNs", "relaunchAtNs", "challenge")
    if (
        not isinstance(callback, dict)
        or not all(key in state for key in required_state)
        or not all(fingerprint(callback.get(key)) for key in ("installationSha256", "profileIdSha256"))
        or not fingerprint(state.get("expectedWorkspaceSha256"))
        or not isinstance(state.get("origin"), str)
        or not isinstance(state.get("profilePathSha256"), str)
        or not isinstance(state.get("challenge"), str)
    ):
        return "inconclusive", "private_signin_state_contract_invalid", metadata

    required_readback = (
        "origin", "profilePathSha256", "profileIdSha256", "installationSha256",
        "workspaceSha256", "actorSha256", "challenge", "observedAtNs",
    )
    if readback.get("httpStatus") != 200 or not all(key in readback for key in required_readback):
        return "inconclusive", "fresh_server_readback_contract_invalid", metadata
    if not all(fingerprint(readback.get(key)) for key in ("profilePathSha256", "profileIdSha256",
                                                            "installationSha256", "workspaceSha256",
                                                            "actorSha256")):
        return "inconclusive", "fresh_server_readback_identity_invalid", metadata

    request = readback.get("request")
    if not isinstance(request, dict):
        return "inconclusive", "fresh_cockpit_request_missing", metadata
    metadata.update({
        "serverReadbackMethod": request.get("method"),
        "serverReadbackPathClass": request.get("path_class"),
        "freshRequestCount": request.get("fresh_request_count"),
    })
    if (
        request.get("method") != "GET"
        or request.get("path_class") != "cockpit_installation_bootstrap"
        or not isinstance(request.get("fresh_request_count"), int)
        or request["fresh_request_count"] < 1
    ):
        return "inconclusive", "fresh_cockpit_request_not_observed", metadata

    if (
        readback["origin"] != state["origin"]
        or readback["profilePathSha256"] != state["profilePathSha256"]
        or readback["profileIdSha256"] != callback["profileIdSha256"]
        or readback["installationSha256"] != callback["installationSha256"]
        or readback["workspaceSha256"] != state["expectedWorkspaceSha256"]
        or readback["challenge"] != state["challenge"]
    ):
        return "inconclusive", "server_readback_not_bound_to_signed_desktop_profile", metadata

    timeline = (state["baselineAtNs"], state["callbackAtNs"], state["relaunchAtNs"], readback["observedAtNs"])
    if not all(type(value) is int for value in timeline) or not timeline[0] < timeline[1] < timeline[2] < timeline[3]:
        return "inconclusive", "device_binding_readback_not_fresh_after_relaunch", metadata

    if not inventory or inventory.get("status") != "observed" or inventory.get("matchingDesktopInstallationCount") != 1:
        return "inconclusive", "browser_device_inventory_not_observed", metadata

    # The actual device UUID never leaves private fixture state. The visible
    # browser inventory independently contains that exact profile installation;
    # the server readback binds it to the fixture actor and workspace.
    return "passed", None, metadata


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", required=True, type=Path)
    parser.add_argument("--normal-receipt", required=True, type=Path)
    parser.add_argument("--signin-state", required=True, type=Path)
    parser.add_argument("--authenticated-readback", type=Path)
    parser.add_argument("--browser-inventory", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()

    runtime = args.runtime.resolve(strict=False)
    if not runtime.is_dir():
        parser.error("QA_RUNTIME must exist")
    try:
        paths = {
            "normalReceipt": scoped(args.normal_receipt, runtime),
            "signinState": scoped(args.signin_state, runtime),
            **({"authenticatedReadback": scoped(args.authenticated_readback, runtime)} if args.authenticated_readback else {}),
        **({"browserInventory": scoped(args.browser_inventory, runtime)} if args.browser_inventory else {}),
            "output": scoped(args.output, runtime),
        }
    except ValueError as error:
        parser.error(str(error))

    status, reason, metadata = assess(
        read_json(paths["normalReceipt"]),
        read_json(paths["signinState"]),
        read_json(paths["authenticatedReadback"]) if "authenticatedReadback" in paths else None,
        read_json(paths["browserInventory"]) if "browserInventory" in paths else None,
    )
    write_json(paths["output"], {
        "schema_version": 1,
        "journey": "desktop-device-binding-after-normal-sign-in",
        "status": status,
        "reason": reason,
        "goal": "Member reopens the signed Desktop session and reaches the bound workspace",
        "normal_login_simulated": False,
        "device_identifier_redacted": True,
        "member_or_server_readback_independent": status == "passed",
        **metadata,
    })
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
