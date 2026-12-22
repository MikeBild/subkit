"""Verdicts and readbacks of desktop-personal-on-installs-browser (QA-14476).

The Desktop shows a switch; two channels independent of its window say what happened:
the app data folder of the disposable profile holds the installed browser runtime, and the
Engine's HTTP API (GET /v1/devices with the sign-in fixture's QA_SIGNIN_READBACK_KEY) says
what the device reports for personal use.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

DEVICES = "/v1/devices"
INSTALLED_NAME = "the browser runtime is installed under the app data folder (browser/…/chrome-<version>)"
NO_SITE_NAME = "no website is allowed, on disk (local-allowances.json) and on the device (HTTP readback)"
REPORTED_NAME = "the device reports browser for personal use (HTTP readback capabilities.personal)"


def ok(name, passed, observed):
    return {"name": name, "passed": bool(passed), "observed": observed}


def gap(name, observed):
    return {"name": name, "passed": None, "status": "harness_gap", "observed": observed}


def _instant(value) -> float | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def this_device(items: list[dict] | None, since: float) -> dict | None:
    """The newest device enrolled at or after `since`: the one this journey's fresh profile registered."""
    fresh = [row for row in items or [] if isinstance(row, dict)
             and (_instant(row.get("enrolled_at")) or 0) >= since - 1]
    return max(fresh, key=lambda row: _instant(row.get("enrolled_at")) or 0, default=None)


def personal(device: dict | None) -> list:
    capabilities = (device or {}).get("capabilities")
    value = capabilities.get("personal") if isinstance(capabilities, dict) else None
    return value if isinstance(value, list) else []


def installed_browser(profile: Path) -> dict:
    """Chrome for Testing directories (with at least one file) under the app data folder's browser/."""
    root = profile / "browser"
    dirs = sorted(path for path in root.rglob("chrome-*") if path.is_dir()) if root.is_dir() else []
    return {"root_exists": root.is_dir(),
            "chrome_dirs": [str(path.relative_to(profile)) for path in dirs if any(p.is_file() for p in path.rglob("*"))],
            "leftover_downloads": sorted(str(p.relative_to(profile)) for p in root.rglob("chrome-download*"))
            if root.is_dir() else []}


def verdicts(readback: dict | None, installed: dict, allowances: dict | None) -> list[dict]:
    disk_sites = (allowances or {}).get("sites") if isinstance(allowances, dict) else None
    install = ok(INSTALLED_NAME, bool(installed.get("chrome_dirs")) and not installed.get("leftover_downloads"),
                 installed)
    if readback is None or readback.get("items") is None:
        why = "the devices could not be read over HTTP"
        return [install, gap(NO_SITE_NAME, why), gap(REPORTED_NAME, why)]
    device = readback.get("device")
    if device is None:
        why = {"reason": "no device was enrolled during this journey", "devices": len(readback["items"])}
        return [install, gap(NO_SITE_NAME, why), gap(REPORTED_NAME, why)]
    counts = device.get("allowance_counts") if isinstance(device.get("allowance_counts"), dict) else {}
    return [install,
            ok(NO_SITE_NAME, isinstance(disk_sites, list) and not disk_sites and counts.get("site") == 0,
               {"local_allowances_sites": disk_sites, "device_site_count": counts.get("site")}),
            ok(REPORTED_NAME, "browser" in personal(device),
               {"device_id": device.get("id"), "personal": personal(device), "online": device.get("online")})]


def _get(origin: str, path: str, key: str, timeout: float) -> dict:
    request = urllib.request.Request(origin.rstrip("/") + path, headers={
        "authorization": "Bearer " + key, "accept": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def devices(origin: str, key: str, timeout: float = 15) -> list[dict] | None:
    """Every device of the workspace; the caller's own when the key may not list all of them."""
    for query in ("?scope=all", ""):
        try:
            listing = _get(origin, DEVICES + query, key, timeout)
        except urllib.error.HTTPError as error:
            if error.code == 403 and query:
                continue
            return None
        except (OSError, ValueError):
            return None
        rows = listing.get("items") if isinstance(listing, dict) else None
        return rows if isinstance(rows, list) else None
    return None


def await_device(origin: str, key: str, since: float, until: float, profile: Path,
                 read=devices, sleep=time.sleep, clock=time.time) -> dict:
    """Polls until this journey's device reports browser for personal use over GET /v1/devices and the
    runtime is installed in the app data folder, or until `until`; the app keeps running meanwhile."""
    polls = 0
    while True:
        items = read(origin, key)
        polls += 1
        device = this_device(items, since)
        installed = installed_browser(profile)
        if ("browser" in personal(device) and installed["chrome_dirs"]) or clock() >= until:
            return {"channel": "Engine HTTP API " + DEVICES, "polls": polls, "items": items, "device": device,
                    "installed_at_readback": installed}
        sleep(3)
