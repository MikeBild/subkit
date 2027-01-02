#!/usr/bin/env python3
"""Run the nightly signed Desktop journeys on a hosted arm64 macOS runner.

Isolation: every journey gets its own disposable profile, receiver, folder
fixture, app-log window and hard timeout. A failing, hanging or crashing
journey is recorded and the next journey starts on a clean process table.
A global deadline stops launching journeys early enough for evidence upload
and the results commit; skipped journeys are recorded as `not_run`.

The script never edits results by hand: every verdict comes from the driver
transcript plus the independent readback assertions in journeys.py.
"""
from __future__ import annotations

import argparse
from contextlib import ExitStack
from functools import partial
import hashlib
import json
import os
import plistlib
import re
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))

import desktop_process  # noqa: E402
import diagnosis as diagnosis_module  # noqa: E402
import expectations as expectations_module  # noqa: E402
import update_source
import journeys as catalog  # noqa: E402
import local_connectors  # noqa: E402
from provenance import HARNESS_FILES
import tray_capture
import vault_native
import tray_journeys
import personal_browser
import app_ask
import relaunch_ask
import terminal_ask
import website_runner
import vault_readback
import vault_browser
import receiver as receiver_module  # noqa: E402
import signin_fixture  # noqa: E402

LOG_DIR = Path.home() / "Library/Logs/SubKit"
PROFILE_FILES = ("profiles.json", "local-allowances.json")
MIN_JOURNEY_SECONDS = 30
# Personal use downloads Chrome for Testing on first use; the device readback waits this long at most.
DEVICE_READBACK_SECONDS = 240
RECONNECT_SECONDS = 75
RECONNECT_RESERVE_SECONDS = 45
# Same shape as the redactor in qa/evidence.py, keeping the timestamp.
LOG_LINE = re.compile(r"^([0-9T:.Z+-]+)\s+(INFO|WARN|ERROR)\s+([a-z][a-z_.-]{0,64})(?:\s|$)")


def utc(ts: float | None = None, *, timespec="milliseconds") -> str:
    moment = datetime.fromtimestamp(ts if ts is not None else time.time(), timezone.utc)
    return moment.isoformat(timespec=timespec).replace("+00:00", "Z")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def select(ids: list[str], shard: str | None, only: list[str] | None) -> list[str]:
    chosen = [i for i in ids if not only or i in only]
    if shard:
        index, total = (int(part) for part in shard.split("/"))
        if not 1 <= index <= total:
            raise ValueError("shard must be k/n with 1 <= k <= n")
        chosen = [i for position, i in enumerate(chosen) if position % total == index - 1]
    return chosen


def substitute(value, mapping: dict[str, str]):
    if isinstance(value, str):
        for key, replacement in mapping.items():
            value = value.replace("{" + key + "}", replacement)
        return value
    if isinstance(value, list):
        return [substitute(item, mapping) for item in value]
    if isinstance(value, dict):
        return {key: substitute(item, mapping) for key, item in value.items()}
    return value


def phase_mapping(ctx, mapping: dict[str, str]) -> dict[str, str]:
    """The placeholders of the next phase: the fixed ones plus what earlier phases stored in the profile."""
    if ctx.captures.get("original_language") in ("system", "de", "en"):
        mapping = {**mapping, "original_language": ctx.captures["original_language"]}
    if not ctx.journey.folder:
        return mapping
    return {**mapping, **catalog.allowance_fields(ctx.read_json("local-allowances.json"), ctx.folder_real)}


def classify(transcripts: list[dict], assertions: list[dict], blocked_reason: str | None,
             harness_error: str | None) -> tuple[str, str]:
    """Return (status, reason). Product assertions decide failed; mechanics decide inconclusive."""
    if blocked_reason:
        return "blocked", blocked_reason
    if harness_error:
        return "inconclusive", harness_error
    for transcript in transcripts:
        status = transcript.get("status")
        if status == "blocked":
            return "blocked", "accessibility-untrusted"
        if status == "assertion_failed":
            step = transcript.get("failed_step", {})
            return "failed", f"assertion step {step.get('index')} ({step.get('op')}) failed"
        if status != "completed":
            step = transcript.get("failed_step", {})
            return "inconclusive", f"harness: step {step.get('index')} ({step.get('op')}) {status}"
    failed = [item["name"] for item in assertions if item.get("passed") is False]
    if failed:
        return "failed", "readback failed: " + "; ".join(failed)
    gaps = [item["name"] for item in assertions if item.get("status") == "harness_gap"]
    if gaps:
        return "inconclusive", "harness gap: " + "; ".join(gaps)
    if not assertions or any(item.get("passed") is not True for item in assertions):
        return "inconclusive", "no independent readback assertion"
    return "passed", "all steps and readbacks passed"


def language_diagnostics(transcripts):
    """Export only bounded language-control metadata, never arbitrary AX text."""
    labels = {"de", "en", "system", "default", "system default", "language", "sprache",
              "deutsch", "english", "german", "systemstandard", "same as system", "wie das system"}
    attributes = {"AXValue", "AXSelected", "AXEnabled", "AXFocused"}
    def scalar(value):
        if value is None or isinstance(value, bool) or type(value) in (int, float):
            return value
        if isinstance(value, str) and value.lower() in labels | {"true", "false", "0", "1"}:
            return value
        return "[redacted]"
    observations = []
    first_failed = None
    for phase, transcript in enumerate(transcripts):
        failed = transcript.get("failed_step") or {}
        if failed and first_failed is None:
            first_failed = {"phase": phase, "index": failed.get("index"),
                            "op": failed.get("op") if failed.get("op") in
                            {"navigate_settings", "verify_settings", "read_language", "change_language", "click", "wait_text", "sleep"} else "other"}
        for row in transcript.get("steps", [])[:100]:
            if row.get("op") not in {"navigate_settings", "verify_settings", "read_language", "change_language"}:
                continue
            raw = row.get("detail", {}).get("language_diagnostics", {})
            controls = []
            for control in raw.get("controls", [])[:60]:
                controls.append({
                    "role": control.get("role") if str(control.get("role", "")).startswith("AX")
                            and str(control.get("role", "")).isalnum() else "unknown",
                    "labels": [scalar(label) for label in control.get("labels", [])[:8]],
                    "attributes": {k: scalar(v) for k, v in control.get("attributes", {}).items() if k in attributes},
                    "relation": control.get("relation") if control.get("relation") in
                            {"language-label", "parent", "child"} else "unknown"})
            missing = raw.get("first_missing")
            observations.append({"phase": phase, "index": row.get("index"), "op": row["op"],
                "first_missing": missing if missing in {"de-toggle", "three-sibling-controls", "unique-selection",
                    "target-selection", "recovery-identity", "recovery-write", "entry-window", "settings-menu-missing", "settings-menu-ambiguous", "settings-menu-disabled", "settings-menu-press-failed", "settings-surface", "entry-surface", "entry-open", "entry-process", "frontmost", "event-access", "shortcut-post", "none"} else "diagnostics-unavailable",
                "controls": controls})
            if "ax_recovery" in raw:
                def counts(sample):
                    sample = sample if isinstance(sample, dict) else {}
                    return {key: max(0, min(sample.get(key), 20000))
                        if type(sample.get(key)) is int else 0 for key in ("web_areas", "markers")}
                observations[-1]["ax_recovery"] = [{
                    "before": counts(item.get("before")), "after": counts(item.get("after")),
                    **{key: item[key] for key in ("off_status", "on_status")
                       if type(item.get(key)) is int and -100000 <= item[key] <= 100000}
                } for item in raw.get("ax_recovery", [])[:3] if isinstance(item, dict)]
            if "visual_capture" in raw:
                observations[-1]["visual_capture"] = [{
                    "status": item.get("status") if item.get("status") in
                        {"capture-failed", "recognition-failed", "recognized"} else "unknown",
                    "text_count": max(0, min(item.get("text_count", 0), 1000))
                        if type(item.get("text_count")) is int else 0
                } for item in raw.get("visual_capture", [])[:8] if isinstance(item, dict)]
            if "visual_markers" in raw:
                observations[-1]["visual_markers"] = [marker for marker in raw.get("visual_markers", [])[:8]
                    if marker in {"welcome", "connect-form", "launch-at-login", "notifications"}]
                observations[-1]["visual_source"] = "ocr"
            activation = raw.get("activation")
            if isinstance(activation, dict):
                observations[-1]["activation"] = {key: activation.get(key) if type(activation.get(key)) is bool else None
                    for key in ("requested", "completed", "same_process", "same_bundle", "error")}
            menu = raw.get("settings_menu")
            if isinstance(menu, dict):
                count = menu.get("matches")
                observations[-1]["settings_menu"] = {
                    "status": menu.get("status") if menu.get("status") in
                        {"missing", "ambiguous", "disabled", "press-failed", "pressed"} else "unknown",
                    "matches": min(count, 100) if type(count) is int and count >= 0 else None,
                    "enabled": menu.get("enabled") if type(menu.get("enabled")) is bool else None}
            navigation = raw.get("navigation")
            if isinstance(navigation, dict):
                observations[-1]["navigation"] = {key: navigation.get(key) if type(navigation.get(key)) is bool else None
                    for key in ("entry_ready", "frontmost", "event_access", "shortcut_posted")}
            for surface_key in ("before_activation", "entry_surface", "post_menu_surface", "settings_surface"):
                surface = raw.get(surface_key)
                if isinstance(surface, dict):
                    windows = []
                    for window in surface.get("windows", [])[:8]:
                        windows.append({
                            "markers": [m for m in window.get("markers", [])[:8]
                                        if m in {"launch-at-login", "notifications", "connect-form", "welcome"}],
                            "roles": {k: min(v, 2500) for k, v in list(window.get("roles", {}).items())[:40]
                                      if k.startswith("AX") and k.isalnum() and len(k) <= 64
                                      and type(v) is int and v >= 0}})
                    observations[-1][surface_key] = {
                        "observed": surface.get("observed") is True, "windows": windows}
                    if "visible_windows" in surface:
                        count = surface.get("visible_windows")
                        observations[-1][surface_key]["visible_windows"] = min(count, 8) if type(count) is int and count >= 0 else None
                    if "web_area" in surface:
                        observations[-1][surface_key]["web_area"] = surface.get("web_area") is True
    return {"source": "ax", "observations": observations, "first_failed_step": first_failed}


def driver_assertions(legs: list[tuple[str, dict, list[dict]]]) -> list[dict]:
    """Keep the driver's observations separate from the requested assertion text.

    Each leg is (name, transcript, steps) as the journey ran it (Context.record), so a continuation or a
    reconnect transcript never shifts the rows of a later phase.
    """
    assertions = []
    for name, transcript, steps in legs:
        rows = {row.get("index"): row for row in (transcript or {}).get("steps", [])}
        failed = (transcript or {}).get("failed_step")
        if failed:
            rows[failed.get("index")] = failed
        for index, step in enumerate(steps):
            if not step.get("assert"):
                continue
            row = rows.get(index)
            detail = row.get("detail", {}) if row else {}
            status = "not_run" if not row else "skipped" if row.get("skipped") else "passed" if row.get("ok") else "failed"
            assertions.append({
                "name": f"driver {name} step {index} ({step['op']})",
                "passed": None if status in ("not_run", "skipped") else row.get("ok"),
                "status": status,
                "expected": step,
                "channel": detail.get("source", "native-driver"),
                "observed": detail if row else None,
            })
    return assertions


def continuation_segments(steps: list[dict]) -> list[tuple[str | None, list[int]]]:
    """Consecutive steps with the same `when` capture, in order: [(capture or None, step indices)]."""
    segments: list[tuple[str | None, list[int]]] = []
    for index, step in enumerate(steps):
        when = step.get("when")
        if segments and segments[-1][0] == when:
            segments[-1][1].append(index)
        else:
            segments.append((when, [index]))
    return segments


def merge_continuation(steps: list[dict], runs: list[tuple[str | None, list[int], dict | None]]) -> dict:
    """One transcript in the continuation's own step numbering from its driver runs (None = skipped segment)."""
    if len(runs) == 1 and runs[0][0] is None and runs[0][2] is not None:
        return runs[0][2]  # an unconditional continuation is one driver run, kept as the driver wrote it
    merged: dict = {"status": "completed", "steps": [], "captures": {}}
    for when, indices, transcript in runs:
        if transcript is None:
            merged["steps"] += [{"index": i, "op": steps[i]["op"], "ok": True, "assert": False, "skipped": True,
                                 "detail": {"skipped": f"{when} was not shown"}, "seconds": 0} for i in indices]
            continue
        def renumber(row, indices=indices):
            index = row.get("index")
            return {**row, "index": indices[index]} if isinstance(index, int) and 0 <= index < len(indices) else row

        merged["steps"] += [renumber(row) for row in transcript.get("steps", [])]
        merged["captures"].update(transcript.get("captures", {}))
        merged["harness_actions"] = merged.get("harness_actions", []) + transcript.get("harness_actions", [])
        for key in ("schema_version", "pid", "accessibility_trusted", "started"):
            if key in transcript:
                merged.setdefault(key, transcript[key])
        if "finished" in transcript:
            merged["finished"] = transcript["finished"]
        if transcript.get("status") != "completed":
            merged["status"] = transcript.get("status", "missing")
            if transcript.get("failed_step"):
                merged["failed_step"] = renumber(transcript["failed_step"])
            break
    if not merged.get("harness_actions"):
        merged.pop("harness_actions", None)
    return merged


def run_continuation(steps: list[dict], run_segment) -> dict:
    """Run a continuation whose steps may depend on what SubKit shows.

    Steps marked `"when": capture` run only when an earlier driver run of this continuation captured
    `capture` as true (a `probe_text` step); otherwise they are recorded as skipped. `run_segment(position,
    steps)` runs one driver invocation on the same process and returns its transcript.
    """
    segments = continuation_segments(steps)
    captures: dict = {}
    runs: list[tuple[str | None, list[int], dict | None]] = []
    for position, (when, indices) in enumerate(segments):
        if when is not None and captures.get(when) is not True:
            runs.append((when, indices, None))
            continue
        transcript = run_segment(position, [{k: v for k, v in steps[i].items() if k != "when"} for i in indices])
        captures.update(transcript.get("captures", {}))
        runs.append((when, indices, transcript))
        if transcript.get("status") != "completed":
            break
    return merge_continuation(steps, runs)


def parse_log_lines(text: str, start_iso: str, end_iso: str) -> list[dict]:
    rows = []
    for line in text.splitlines():
        match = LOG_LINE.match(line)
        if not match or not (start_iso <= match[1] <= end_iso):
            continue
        rows.append({"at": match[1], "level": match[2], "event": match[3]})
    return rows


class LogWindow:
    """Byte-offset delta of the account-wide Desktop log during one journey."""

    def __init__(self):
        self.sizes = {}
        if LOG_DIR.is_dir():
            for path in LOG_DIR.glob("subkit.log*"):
                self.sizes[path.name] = (path.stat().st_ino, path.stat().st_size)

    def collect(self, start_iso: str, end_iso: str) -> list[dict]:
        rows = []
        if not LOG_DIR.is_dir():
            return rows
        for path in sorted(LOG_DIR.glob("subkit.log*")):
            stat = path.stat()
            inode, size = self.sizes.get(path.name, (stat.st_ino, 0))
            offset = size if inode == stat.st_ino and stat.st_size >= size else 0
            with path.open("rb") as handle:
                handle.seek(offset)
                rows += parse_log_lines(handle.read(8 * 1024 * 1024).decode("utf-8", "replace"), start_iso, end_iso)
        return sorted(rows, key=lambda row: row["at"])


class Context:
    def __init__(self, journey, work: Path, version: str, host: str):
        self.journey = journey
        self.work = work
        self.profile = work / "profile"
        self.version = version
        self.host = host
        self.home = str(Path.home())
        self.journal: list[dict] = []
        self.app_log: list[dict] = []
        self.captures: dict = {}
        self.transcripts: list[dict] = []
        # (name, transcript, steps) of every driver run in order; driver_assertions maps steps per leg.
        self.legs: list[tuple[str, dict, list[dict]]] = []
        self.phase_starts: list[float] = []
        self.snapshots: list[dict] = []
        self.exited_by_itself = False
        self.alive_mid = False
        self.upstream_version: str | None = None
        self.folder_real: str | None = None
        self.login_items: dict | None = None
        self.min_server = os.environ.get("QA_MIN_SERVER_VERSION") or "0.0.0"
        self.signin: dict = {}
        self.signin_origin = os.environ.get("QA_SIGNIN_ORIGIN") or ""
        self.engine_log_offset = 0
        self.update: dict = {}
        # A unique synthetic text per run, typed by journeys that read their capture back over HTTP.
        self.capture_text = tray_capture.capture_text(os.urandom(4).hex())
        # QA-11: per-run note text and fixture Engine outage observations.
        self.nonce = "qa-tray-" + os.urandom(4).hex()
        self.outage: dict = {}
        # The independent HTTP readback of either journey family.
        self.readback: dict | None = None
        # QA-14480: the macOS permissions given for the app-ask journeys and their observation (app_ask.py).
        self.app_grants: dict | None = None
        self.app_ask: dict | None = None
        # QA-14485: the chat after the relaunch (relaunch_ask.py), the website journey (website_runner.py) and the
        # Mac's local-network address its page server listens on.
        self.app_ask_again: dict | None = None
        self.website: dict | None = None
        self.lan: str | None = None

    def record(self, name: str, transcript: dict, steps: list[dict]):
        """Keep one driver transcript together with the steps it ran."""
        self.transcripts.append(transcript)
        self.legs.append((name, transcript, steps))

    def engine_requests(self):
        return engine_requests_since(self.engine_log_offset)

    def read_json(self, name):
        path = self.profile / name
        try:
            return json.loads(path.read_text())
        except (OSError, ValueError):
            return None

    def profile_file(self, name):
        return (self.profile / name).exists()

    def read_json_after_phase(self, index, name):
        return self.snapshots[index].get(name) if index < len(self.snapshots) else None

    def store_after_phase(self, index):
        return self.read_json_after_phase(index, "profiles.json")

    def phase_started(self, index):
        return self.phase_starts[index] if index < len(self.phase_starts) else None


def running(executable: str) -> list[int]:
    result = subprocess.run(["pgrep", "-x", executable], capture_output=True, text=True, timeout=10)
    return [int(pid) for pid in result.stdout.split()]


# bug #1589: a Desktop process that was just stopped can still be exiting when the next journey or
# phase checks for leftovers. Wait for it (bounded) instead of blocking at the first look.
EXIT_WAIT_SECONDS = 20.0
EXIT_POLL_SECONDS = 0.25
# bug #1791: how long a journey's own Desktop process gets to quit, and to disappear after it was killed.
QUIT_SECONDS = 8.0
KILL_SECONDS = 5.0


def wait_for_exit(executable: str, seconds: float, probe=None, poll: float | None = None) -> dict:
    """Poll until no `executable` process runs or `seconds` passed. Never signals a process.

    Returns {"pids": every PID seen, "remaining": PIDs still running, "waited_seconds", "bound_seconds"}."""
    probe = probe or running
    poll = EXIT_POLL_SECONDS if poll is None else poll
    began = time.monotonic()
    remaining = probe(executable)
    seen = list(remaining)
    while remaining and time.monotonic() - began < seconds:
        time.sleep(min(poll, max(0.0, seconds - (time.monotonic() - began))))
        remaining = probe(executable)
        seen += [pid for pid in remaining if pid not in seen]
    waited = round(time.monotonic() - began, 2) if seen else 0.0
    return {"pids": seen, "remaining": remaining, "waited_seconds": waited, "bound_seconds": seconds}


def exit_bound(deadline: float, reserve: float = 0) -> float:
    """The exit wait never runs into the time a journey or the whole run still needs."""
    return max(0.0, min(EXIT_WAIT_SECONDS, deadline - time.time() - reserve))


def end_own(desktops: desktop_process.Desktops, executable: str, grace: float | None = None,
            skip=()) -> list[dict]:
    """End every running Desktop process that belongs to this journey, and no other (bug #1791)."""
    if not desktops.launched and not desktops.installed:
        return []
    try:
        pids = [pid for pid in running(executable) if pid not in skip]
    except (OSError, subprocess.SubprocessError):
        return []
    return desktops.end(pids, QUIT_SECONDS if grace is None else grace, KILL_SECONDS)


def end_leftovers(earlier, executable: str, grace: float) -> list[dict]:
    """End what earlier journeys of this run left behind and name the journey of each process. Update journeys
    install to the same path, so the newest journey that owns a process is the one that left it."""
    rows = {}
    for desktops in reversed(earlier):
        for row in end_own(desktops, executable, grace, skip=rows):
            rows[row["pid"]] = {"journey": desktops.journey, **row}
    return list(rows.values())


def await_restart(desktops: desktop_process.Desktops, executable: str, seconds: float):
    """The app the updater started again after "Restart now", or None when none appears within `seconds`."""
    limit = time.monotonic() + seconds
    while True:
        found = [i for i in desktops.own(running(executable)) if i not in desktops.launched]
        if found or time.monotonic() >= limit:
            return desktop_process.Restarted(max(found, key=lambda i: i.started)) if found else None
        time.sleep(EXIT_POLL_SECONDS)


def stop(process: subprocess.Popen | None, grace: float = 8) -> bool:
    """Ask the app to quit, then force it. Returns True when it had already exited."""
    if process is None:
        return True
    if process.poll() is not None:
        return True
    try:
        os.kill(process.pid, signal.SIGTERM)
        process.wait(timeout=grace)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=5)
    except ProcessLookupError:
        pass
    return False


def version_tuple(value: str | None) -> tuple:
    try:
        return tuple(int(part) for part in (value or "").split("-")[0].split("."))
    except ValueError:
        return ()


def bundle_version(app: Path) -> str | None:
    try:
        return plistlib.loads((app / "Contents/Info.plist").read_bytes()).get("CFBundleShortVersionString")
    except (OSError, ValueError):
        return None


def install_previous_release(target: Path, deadline: float = float("inf"), previous=None) -> tuple[Path, str]:
    """Download, verify and copy the previous signed Desktop release (QA_UPDATE_FROM_RELEASE).

    Every call is bounded by the journey deadline; running out of time raises, which the
    runner records as an inconclusive harness result for this journey only."""
    def limit(seconds: float) -> float:
        left = deadline - time.time() - 30
        if left < 5:
            raise TimeoutError("journey deadline reached while installing the previous release")
        return min(seconds, left)

    previous = previous or json.loads(os.environ["QA_UPDATE_FROM_RELEASE"])
    runtime = target / "release"
    runtime.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "QA_RELEASE": json.dumps(previous), "QA_RUNTIME": str(runtime)}
    for attempt in range(3):  # infrastructure retry around the download only
        try:
            if subprocess.run([sys.executable, "qa/release.py", "download", "subkit-desktop-mac-arm64.dmg"],
                              cwd=ROOT, env=env, timeout=limit(240)).returncode == 0:
                break
        except subprocess.TimeoutExpired:
            print(f"Previous release download attempt {attempt + 1} exceeded 240 s", flush=True)
        time.sleep(15)
    else:
        raise RuntimeError("previous release download failed")
    mount = target / "mount"
    mount.mkdir(exist_ok=True)
    subprocess.run(["hdiutil", "attach", "-readonly", "-nobrowse", "-mountpoint", str(mount),
                    str(runtime / "subkit-desktop-mac-arm64.dmg")], check=True, capture_output=True, timeout=limit(120))
    try:
        bundles = list(mount.glob("*.app"))
        if len(bundles) != 1:
            raise RuntimeError("previous DMG does not hold exactly one app")
        app = target / bundles[0].name
        subprocess.run(["ditto", str(bundles[0]), str(app)], check=True, timeout=limit(180))
    finally:
        try:
            subprocess.run(["hdiutil", "detach", str(mount)], capture_output=True, timeout=60)
        except subprocess.TimeoutExpired:
            subprocess.run(["hdiutil", "detach", "-force", str(mount)], capture_output=True, timeout=30)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True, capture_output=True,
                   timeout=limit(180))
    if bundle_version(app) != previous["version"]:
        raise RuntimeError("previous bundle version differs from its release")
    return app, previous["version"]


def wait_for_update(app: Path, version: str, executable: str, seconds: float = 150) -> dict:
    """After the restart, Squirrel replaces the bundle in place. Read it back from disk."""
    deadline = time.time() + seconds
    while time.time() < deadline and bundle_version(app) != version:
        time.sleep(2)
    # The updater starts the app again; run_journey takes that process over by its identity (await_restart).
    time.sleep(3)
    try:
        check = subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], capture_output=True,
                               text=True, timeout=180)
    except subprocess.TimeoutExpired:
        return {"version_after": bundle_version(app), "codesign_ok": False, "codesign": "codesign timed out"}
    return {"version_after": bundle_version(app), "codesign_ok": check.returncode == 0,
            "codesign": (check.stderr or "valid").strip()[:300]}


def lan_address() -> str:
    for interface in ("en0", "en1", "en2"):
        try:
            result = subprocess.run(["ipconfig", "getifaddr", interface], capture_output=True, text=True, timeout=10)
        except subprocess.TimeoutExpired:
            continue
        if result.returncode == 0 and result.stdout.strip():
            return result.stdout.strip()
    return "192.0.2.10"


def upstream_version() -> str | None:
    try:
        request = urllib.request.Request(catalog.UPSTREAM + catalog.DESCRIPTOR, headers={"accept": "application/json"})
        with urllib.request.urlopen(request, timeout=10) as response:
            return json.load(response).get("version")
    except Exception:  # noqa: BLE001 - any failure means the prerequisite is missing
        return None


def login_items() -> dict:
    try:
        result = subprocess.run(["sudo", "-n", "sfltool", "dumpbtm"], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.TimeoutExpired) as error:
        return {"readable": False, "reason": type(error).__name__}
    if result.returncode:
        return {"readable": False, "exit": result.returncode}
    return {"readable": True, "contains_bundle": catalog.BUNDLE_ID in result.stdout}


def downscale(folder: Path, keep_png: bool = False):
    """Shrink screenshots for the repository. A failed journey keeps PNG, which the issue
    publisher requires for native screenshot attachments."""
    for image in folder.rglob("*.png"):
        if image.name.startswith("."):
            image.unlink(missing_ok=True)
            continue
        if keep_png:
            try:
                subprocess.run(["sips", "-Z", "1280", str(image)], capture_output=True, timeout=30)
            except subprocess.TimeoutExpired:
                pass
            continue
        target = image.with_suffix(".jpg")
        try:
            result = subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "60", "-Z", "1280",
                                     str(image), "--out", str(target)], capture_output=True, timeout=30)
        except subprocess.TimeoutExpired:
            continue
        if result.returncode == 0 and target.exists():
            image.unlink()


def driver_env(journey) -> dict:
    """Environment of the native driver for one journey. Every journey except the update journeys
    dismisses a modal "Update ready" alert (pressing "Later", logged as a harness action): an app
    older than the newest release must never block the suite. The update journeys need that alert."""
    env = dict(os.environ)
    env.pop("QA_STDIO_PRIVATE_EVIDENCE", None)
    if journey.local_stdio:
        env["QA_STDIO_PRIVATE_EVIDENCE"] = "1"
    env.pop("QA_DISMISS_UPDATE_ALERT", None)
    if not journey.update_from_previous:
        env["QA_DISMISS_UPDATE_ALERT"] = "1"
    return env


def stdio_fields(ctx):
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Desktop stdio fixture requires Node on the hosted runner")
    ctx.stdio_slug = "qa-stdio-" + os.urandom(4).hex()
    fixture = ctx.stdio_slug + "-env-dump.mjs"
    shutil.copyfile(ROOT / "qa/lib/fixtures/env-dump-mcp.mjs", ctx.work / fixture)
    (ctx.work / "qa-node").symlink_to(node)
    ctx.stdio_args = [fixture, "--start-journal", "stdio-starts.jsonl"]
    ctx.stdio_command = shlex.join(["./qa-node", *ctx.stdio_args])
    return {"node": "./qa-node", "stdio_args": "\n".join(ctx.stdio_args), "profile": str(ctx.profile),
            "stdio_slug": ctx.stdio_slug, "stdio_command": ctx.stdio_command, "stdio_ps": ctx.stdio_command}


def collect_stdio_evidence(ctx, start, end):
    """Retain connector routes and audit rows from this Desktop workspace before deleting its profile."""
    log = ctx.profile / "local/default/logs/engine.log"
    ctx.stdio_events = []
    with log.open() as source:
        for line in source:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if not isinstance(event, dict) or not start <= event.get("ts", "") <= end:
                continue
            action = event.get("action", "")
            path = re.sub(r"^/cockpit/i/[^/]+/api(?=/v1/)", "", event.get("path", ""))
            if not (action.startswith("connector.") or
                    (action == "request.completed" and re.fullmatch(r"/v1/connectors(?:/.*)?", path))):
                continue
            row = {k: event[k] for k in ("ts", "action", "module", "resource_id", "trace_id", "execution_id",
                                          "actor_type", "method") if k in event}
            if action == "request.completed":
                row.update(path=path, logged_path=event["path"], status=event.get("status", event.get("status_code")))
            metadata = event.get("metadata") or {}
            row.update({k: metadata[k] for k in ("error_code", "slug") if k in metadata})
            ctx.stdio_events.append(row)
    (ctx.work / "stdio-engine.jsonl").write_text("".join(json.dumps(e) + "\n" for e in ctx.stdio_events))
    marker = ctx.work / "stdio-starts.jsonl"
    starts = [json.loads(line) for line in marker.read_text().splitlines()] if marker.exists() else []
    ctx.stdio_starts = [{"ts": s["started_at"], "pid": s["pid"], "matches_args": s["argv"] == ctx.stdio_args[1:]}
                        for s in starts]


def bundle_identity(app, executable, version):
    """Verify the exact executable about to run, without exporting parent paths."""
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    signature = subprocess.run(
        ["/usr/bin/codesign", "--verify", "--deep", "--strict", str(app)],
        capture_output=True, timeout=120)
    actual = info.get("CFBundleShortVersionString")
    identity = {
        "bundle_basename": app.name[:256],
        "identifier": str(info.get("CFBundleIdentifier", ""))[:256],
        "executable": str(info.get("CFBundleExecutable", ""))[:256],
        "executable_sha256": sha256(app / "Contents/MacOS" / executable),
        "version_repr": repr(actual)[:256], "version_type": type(actual).__name__,
        "expected_version": version[:256],
        "signature_exit": signature.returncode,
    }
    valid = (signature.returncode == 0 and actual == version
             and info.get("CFBundleExecutable") == executable
             and bool(info.get("CFBundleIdentifier")))
    return identity, valid


def steps_on(driver: Path, pid: int, deadline: float, env: dict, directory: Path, steps: list[dict],
             limit: float = 45) -> dict:
    """Runs driver steps on the already running app (app ask, website and relaunch journeys) within the deadline."""
    directory.mkdir(parents=True, exist_ok=True)
    script, transcript = directory / "script.json", directory / "transcript.json"
    script.write_text(json.dumps(steps, ensure_ascii=False))
    try:
        subprocess.run([str(driver), str(pid), str(script), str(transcript), str(directory)],
                       timeout=max(1, min(limit, deadline - time.time())), capture_output=True, env=env)
    except subprocess.TimeoutExpired:
        return {"status": "timeout"}
    return json.loads(transcript.read_text()) if transcript.exists() else {}


def run_journey(journey, app: Path, executable: str, driver: Path, out: Path, version: str, lan: str,
                hard_deadline: float | None = None, previous=None, desktops=None, earlier=()) -> dict:
    """`desktops` records the Desktop processes of this journey; `earlier` holds those of the journeys before it."""
    desktops = desktops or desktop_process.Desktops(journey.id)
    work = out / journey.id
    if work.exists():
        shutil.rmtree(work)
    (work / "profile").mkdir(parents=True)
    # bug #1791: what an earlier journey of this run left behind is ended here, so it cannot block this one.
    quit_seconds = min(QUIT_SECONDS, exit_bound(hard_deadline or float("inf"), reserve=MIN_JOURNEY_SECONDS))
    ended_leftovers = end_leftovers(earlier, executable, quit_seconds)
    # The previous journey's Desktop may still be exiting. The wait ends before the hard deadline leaves
    # less than the minimum journey time main() launches with; a hard deadline that is already the
    # journey's own (hosted predecessor discovery) would otherwise leave no wait at all (bug #1589).
    preflight = {"boundary": "preflight",
                 **wait_for_exit(executable, exit_bound(hard_deadline or float("inf"),
                                                        reserve=min(journey.timeout, MIN_JOURNEY_SECONDS)))}
    started = time.time()
    # A journey never runs past the global deadline, so the job keeps time for upload and commit.
    deadline = min(started + journey.timeout, hard_deadline or float("inf"))
    precision = "microseconds" if journey.vault_plan else "milliseconds"
    result = {"id": journey.id, "title": journey.title, "started": utc(started, timespec=precision), "phases": []}
    if preflight["pids"]:
        result["exit_waits"] = [preflight]
    if ended_leftovers:
        result["leftovers_ended"] = ended_leftovers
    leftovers = preflight["remaining"]
    if leftovers:
        result.update(status="blocked", reason="Desktop is already running; close it before retrying",
                      assertions=[], expected=journey.expected, action=journey.action, persona=journey.persona,
                      existing_pids=leftovers, finished=utc(timespec=precision),
                      seconds=round(time.time() - started, 1),
                      basis=[{"file": f, "line": line, "quote": quote} for f, line, quote in journey.basis])
        shutil.rmtree(work / "profile")
        (work / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        return result

    fixtures = ExitStack()
    connector_mapping = {}
    server = thread = None
    host = "localhost:0"
    ctx = Context(journey, work, version, host)
    ctx.lan = lan
    blocked = harness_error = None
    folder_root = None
    update_root = None
    owned_processes = []
    restarted = None
    ended = []
    console = None
    bound_identity = None
    bound_path = app.resolve()
    phases = update_source.steps_for(journey.phases, (previous or {}).get("update_prompt", "dialog"))
    try:
        if journey.update_from_previous:
            update_root = Path(os.environ["QA_RUNTIME"]) / "update-journey"
            shutil.rmtree(update_root, ignore_errors=True)
            installing = time.time()
            app, from_version = install_previous_release(update_root, deadline, previous)
            desktops.install(app / "Contents/MacOS" / executable, installing)
            if previous:
                ctx.update["source"] = update_source.proof(previous)
            ctx.update.update(from_version=from_version, version_before=bundle_version(app))
        if journey.receiver == {"mode": "local-connectors"}:
            try:
                connector_mapping = fixtures.enter_context(local_connectors.serve(work))
            except (OSError, subprocess.SubprocessError) as error:
                harness_error = f"localhost fixture setup: {error}"
        elif journey.receiver:
            mode = journey.receiver["mode"]
            fixture = substitute(journey.receiver.get("fixture"), {"version": version})
            server = receiver_module.serve(mode, work / "receiver-journal.jsonl", work / "receiver-port",
                                           journey.receiver.get("host", "127.0.0.1"), fixture,
                                           catalog.UPSTREAM if mode == "proxy" else None)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            host = f"localhost:{server.server_address[1]}"
            ctx.host = host
            if mode == "proxy":
                ctx.upstream_version = upstream_version()
                if not ctx.upstream_version:
                    blocked = "real SubKit server descriptor unreachable from the runner"
        if any("subkit-cloud" in json.dumps(phase) or "Use SubKit Cloud" in json.dumps(phase) for phase in journey.phases):
            ctx.upstream_version = ctx.upstream_version or upstream_version()
            if not ctx.upstream_version:
                blocked = "SubKit Cloud descriptor unreachable from the runner"
        if journey.real_server and ctx.upstream_version and \
                version_tuple(ctx.upstream_version) < version_tuple(ctx.min_server):
            blocked = (f"the real SubKit server runs {ctx.upstream_version}, older than this app's minimum "
                       f"server version {ctx.min_server}")
        mapping = {"origin": f"http://{host}", "host": host, "lan_origin": f"http://{lan}:{host.split(':')[1]}",
                   "version": version, "home": ctx.home, "upstream": catalog.UPSTREAM, "min_server": ctx.min_server,
                   "signin_origin": ctx.signin_origin, "profile": str(ctx.profile.resolve()), "nonce": ctx.nonce,
                   "capture_text": ctx.capture_text, **connector_mapping}
        if journey.vault_plan:
            ctx.vault = fixtures.enter_context(vault_native.paired_session(work, Path(os.environ["QA_RUNTIME"]), journey.vault_plan))
            ctx.vault_rows = []
            mapping["members_origin"] = ctx.vault.origins["members.example.localhost"]
            mapping["shop_origin"] = ctx.vault.origins["shop.localhost"]
            for key, host in catalog.VAULT_WEBSITE_HOSTS.items():
                mapping[key] = ctx.vault.origins[host]
        if journey.local_stdio:
            mapping.update(stdio_fields(ctx))
        if journey.folder:
            # Not below the checkout: `.runtime` is a hidden folder, which SubKit rightly refuses.
            folder_root = Path.home() / "QA Nightly Desktop" / journey.id
            folder = folder_root / f"qa-nightly-{os.urandom(3).hex()}"
            folder.mkdir(parents=True)
            (folder / catalog.FOLDER_FILE[0]).write_text(catalog.FOLDER_FILE[1])
            ctx.folder_real = os.path.realpath(folder)
            mapping.update(folder=ctx.folder_real, folder_name=folder.name,
                           folder_display="~/" + os.path.relpath(ctx.folder_real, os.path.realpath(Path.home())))
        if (journey.signin_fixture or journey.needs_browser) and not blocked:
            # Desktop hands the sign-in to the default browser; make that a browser that keeps the
            # fixture's Secure session cookie on http://localhost before the app starts (issue #13).
            # bug #1589: every needs_browser journey needs the same hand-off; its probe reaches the receiver.
            if journey.signin_fixture:
                signin_browser = prepare_signin_browser(work, ctx.signin_origin, owned_processes)
            else:
                signin_browser = prepare_signin_browser(work, f"http://{host}", owned_processes,
                                                        requests=journal_requests(work / "receiver-journal.jsonl"))
            result["signin_browser"] = signin_browser
            if signin_browser.get("status") != "ready":
                stage = "browser sign-in" if journey.signin_fixture else "browser hand-off"
                harness_error = f"{stage}: {signin_browser.get('reason', 'default browser not set')}"
        if journey.app_ask and not blocked and not harness_error:
            # Given (QA-14480): Apps needs Accessibility and Screen Recording for the signed app; only the grants
            # inserted here are taken back when the journey ends.
            try:
                with (app / "Contents/Info.plist").open("rb") as info:
                    signed_bundle = plistlib.load(info).get("CFBundleIdentifier") or catalog.BUNDLE_ID
                ctx.app_grants = app_ask.grant_permissions(signed_bundle)
                fixtures.callback(app_ask.revoke_permissions, ctx.app_grants)
            except (OSError, ValueError, subprocess.SubprocessError) as error:
                ctx.app_grants = {"error": f"{type(error).__name__}: {str(error)[:200]}"}
            result["app_grants"] = ctx.app_grants
        log_window = LogWindow()
        window_start = utc()
        for index, phase in enumerate(phases if not blocked and not harness_error else []):
            remaining = deadline - time.time()
            if remaining < 10:
                harness_error = f"journey timeout before phase {index}"
                break
            taken_over = restarted.pid if restarted else None
            leftover = wait_for_exit(executable, exit_bound(deadline, reserve=10),
                                     probe=lambda name, own=taken_over: [pid for pid in running(name) if pid != own])
            if leftover["pids"]:
                result.setdefault("exit_waits", []).append({"boundary": f"phase-{index}", **leftover})
            if leftover["remaining"]:
                blocked = "Desktop process outside this phase is running; close it before retrying"
                break
            # bug #1589: the wait used part of the journey's time; the driver gets only what is left.
            remaining = deadline - time.time()
            if remaining < 10:
                harness_error = f"journey timeout before phase {index}"
                break
            if journey.id in {"desktop-language-persists", "desktop-correct-malformed-invitation-input"}:
                identity, valid = bundle_identity(app, executable, version)
                bound_identity = bound_identity or identity
                valid = valid and identity == bound_identity and app.resolve() == bound_path
                result.setdefault("bundle_checks", []).append({
                    "phase": index, "boundary": "before-launch", **identity, "matches": valid})
                if not valid:
                    harness_error = "bundle identity or signature changed before launch"
                    break
            if journey.engine_outage and index == 1:
                # Given: the Engine is stopped. The app starts signed in without reaching it.
                ctx.outage["stopped"] = engine_control("stop", ctx.outage)
                if not ctx.outage["stopped"]:
                    harness_error = "the fixture Engine could not be stopped"
                    break
            phase_dir = work / f"phase-{index}"
            phase_dir.mkdir()
            script = phase_dir / "script.json"
            script.write_text(json.dumps(substitute(phase, phase_mapping(ctx, mapping)), indent=1))
            console = open(os.devnull, "ab") if journey.local_stdio else (work / "console.raw").open("ab")
            ctx.phase_starts.append(time.time())
            if restarted and restarted.poll() is None:
                process = restarted
            else:
                process = subprocess.Popen([str(app / "Contents/MacOS" / executable), f"--user-data-dir={ctx.profile}"],
                                           cwd=work if journey.local_stdio else None,
                                           stdout=console, stderr=subprocess.STDOUT, start_new_session=True)
                owned_processes.append(process)
                desktops.launch(process.pid)
            transcript_path = phase_dir / "transcript.json"
            try:
                subprocess.run([str(driver), str(process.pid), str(script), str(transcript_path), str(phase_dir)],
                               timeout=max(5, deadline - time.time() - 8), capture_output=True, env={**driver_env(journey), "QA_TESTED_APP_BUNDLE": str(app.resolve())})
            except subprocess.TimeoutExpired:
                harness_error = f"driver timed out in phase {index}"
            transcript = {}
            if transcript_path.exists():
                try:
                    transcript = json.loads(transcript_path.read_text())
                except ValueError:
                    harness_error = harness_error or f"unreadable transcript in phase {index}"
            elif not harness_error:
                harness_error = f"driver wrote no transcript in phase {index}"
            ctx.record(f"phase {index}", transcript, phase)
            ctx.captures.update(transcript.get("captures", {}))
            if "alive" in transcript.get("captures", {}):
                ctx.alive_mid = transcript["captures"]["alive"] is True
            if server and journey.await_path and transcript.get("status") == "completed":
                # The browser is a separate process; give it a bounded time to reach the receiver.
                waited = time.time()
                while time.time() - waited < 20 and not any(
                        row["path"] == journey.await_path
                        for row in receiver_module.read_journal(work / "receiver-journal.jsonl")):
                    time.sleep(0.5)
                result.setdefault("browser_wait_seconds", []).append(round(time.time() - waited, 1))
            if journey.signin_fixture and index == 0 and transcript.get("status") == "completed":
                # The nightly driver opened the browser sign-in; the native sign-in driver now
                # completes the provider and confirmation pages in the system browser.
                ctx.signin = browser_signin(process.pid, ctx, work, deadline)
                if ctx.signin.get("status") == "observed_pending_relaunch" and journey.continuation:
                    cont_dir = work / "phase-0-continued"
                    cont_dir.mkdir()
                    cont_steps = substitute(journey.continuation, mapping)
                    single = len(continuation_segments(cont_steps)) == 1
                    timed_out = []

                    def run_segment(position, steps, cont_dir=cont_dir, single=single, pid=process.pid):
                        # One driver run on the same process; a conditional continuation keeps one folder per run.
                        directory = cont_dir if single else cont_dir / f"segment-{position}"
                        directory.mkdir(exist_ok=True)
                        (directory / "script.json").write_text(json.dumps(steps, indent=1))
                        try:
                            subprocess.run([str(driver), str(pid), str(directory / "script.json"),
                                            str(directory / "transcript.json"), str(directory)],
                                           timeout=max(5, deadline - time.time() - 8), capture_output=True,
                                           env=driver_env(journey))
                        except subprocess.TimeoutExpired:
                            timed_out.append(position)
                        path = directory / "transcript.json"
                        return json.loads(path.read_text()) if path.exists() else {}

                    continued = run_continuation(cont_steps, run_segment)
                    if timed_out:
                        harness_error = "driver timed out after the browser sign-in"
                    if not single:
                        (cont_dir / "transcript.json").write_text(json.dumps(continued, indent=1, ensure_ascii=False))
                    ctx.record("phase 0 continued", continued, cont_steps)
                    ctx.captures.update(continued.get("captures", {}))
                    if journey.device_readback and continued.get("status") == "completed" and not harness_error:
                        ctx.readback = personal_browser.await_device(
                            ctx.signin_origin, os.environ.get("QA_SIGNIN_READBACK_KEY") or "", ctx.phase_starts[0],
                            min(time.time() + DEVICE_READBACK_SECONDS, deadline - 30), ctx.profile)
                        (work / "http-readback.json").write_text(
                            json.dumps(ctx.readback, indent=1, ensure_ascii=False) + "\n")
                    ask_steps = partial(steps_on, driver, process.pid, deadline, driver_env(journey))
                    chat_ports = {"engine_factory": vault_readback.FixtureEngine, "open_chat": vault_native.open_chat,
                                  "configure_model": vault_native.configure_model}
                    if journey.app_ask and continued.get("status") == "completed" and not harness_error:
                        try:
                            if journey.app_ask == "terminal":
                                ctx.app_ask = terminal_ask.run(ctx, ask_steps, deadline, **chat_ports)
                            else:
                                # QA-14485: the relaunch journey's first leg is the allow journey's.
                                mode = "allow" if journey.app_ask == "relaunch" else journey.app_ask
                                ctx.app_ask = app_ask.run(ctx, mode, ask_steps, deadline, **chat_ports)
                        except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
                            ctx.app_ask = {"error": f"app ask setup or readback failed ({type(error).__name__}: "
                                                    f"{str(error)[:200]})"}
                        (work / "app-ask.json").write_text(json.dumps(ctx.app_ask, indent=1, ensure_ascii=False) + "\n")
                    if journey.website_runner and continued.get("status") == "completed" and not harness_error:
                        try:
                            ctx.website = website_runner.run(ctx, ctx.lan, ask_steps, deadline, **chat_ports)
                        except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
                            ctx.website = {"error": f"website journey setup or readback failed "
                                                    f"({type(error).__name__}: {str(error)[:200]})"}
                        (work / "website.json").write_text(json.dumps(ctx.website, indent=1, ensure_ascii=False) + "\n")
                    if journey.vault_plan and continued.get("status") == "completed" and not harness_error:
                        try:
                            def desktop_steps(directory, steps, limit=45):
                                directory.mkdir(parents=True)
                                script = directory / "script.json"
                                transcript = directory / "transcript.json"
                                script.write_text(json.dumps([catalog.attach(), *steps]))
                                subprocess.run([str(driver), str(process.pid), str(script), str(transcript),
                                                str(directory)], timeout=max(1, min(limit, deadline - time.time())),
                                               capture_output=True, env=driver_env(journey))
                                return json.loads(transcript.read_text())

                            def capture_live(leg, command_id):
                                directory = work / leg / command_id
                                transcript = desktop_steps(directory, [
                                    *catalog.open_live_view(),
                                    catalog.text("Latest redacted screenshot", timeout=10),
                                    {"op": "copy_live_png", "any": ["Latest redacted screenshot"]}])
                                if transcript.get("status") != "completed":
                                    raise RuntimeError("the paired Desktop could not export the Live View image")
                                return directory / "live.png"

                            def hand_back(chat):
                                # The card in the chat opens the page; Desktop then says whose turn it is,
                                # and only the answer on the card lets SubKit go on.
                                try:
                                    if not chat.open_handover(deadline):
                                        return None
                                    result = desktop_steps(work / "frame-handover", [
                                        *catalog.open_live_view(),
                                        catalog.text("Your turn", timeout=15)])
                                    if result.get("status") != "completed":
                                        return None
                                    return True if chat.finish_handover(deadline) else None
                                except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
                                    return None

                            def payment_notice(stage):
                                try:
                                    transcript = desktop_steps(work / ("payment-" + stage), [
                                        {"op": "payment_notices", "as": "notices",
                                         "timeout": 12 if stage == "pending" else 0}])
                                    if transcript.get("status") == "completed":
                                        return transcript["captures"].get("notices")
                                except (OSError, ValueError, subprocess.SubprocessError):
                                    pass
                                return None

                            ctx.payment_notice = payment_notice
                            ctx.hand_back = hand_back
                            vault_native.await_browser(ctx, deadline)
                            allowed = steps_on(driver, process.pid, deadline, driver_env(journey), work / "websites",
                                               catalog.allow_vault_websites(journey.vault_plan, ctx.vault.origins))
                            if allowed.get("status") != "completed":
                                raise RuntimeError("the fixture websites could not be allowed in SubKit Desktop")
                            vault_native.await_websites(ctx, deadline)
                            ctx.vault_rows = vault_native.run_chat(ctx, deadline, capture_live)
                        except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
                            harness_error = f"vault chat: {error}" if type(error) is RuntimeError else (
                                f"vault chat setup or readback: {type(error).__name__}")
                elif ctx.signin.get("status") != "observed_pending_relaunch":
                    harness_error = harness_error or diagnosis_module.signin_reason(ctx.signin, engine_requests_since(0))
            if journey.app_ask == "relaunch" and index == 1 and transcript.get("status") == "completed" \
                    and not harness_error:
                # QA-14485: the relaunched app on the same profile; the person asks the chat to use the app again.
                try:
                    ctx.app_ask_again = relaunch_ask.again(
                        ctx, partial(steps_on, driver, process.pid, deadline, driver_env(journey)), deadline,
                        engine_factory=vault_readback.FixtureEngine, open_chat=vault_native.open_chat,
                        configure_model=vault_native.configure_model)
                except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
                    ctx.app_ask_again = {"error": f"relaunch chat setup or readback failed ({type(error).__name__}: "
                                                  f"{str(error)[:200]})"}
                (work / "relaunch-ask.json").write_text(
                    json.dumps(ctx.app_ask_again, indent=1, ensure_ascii=False) + "\n")
            if journey.engine_outage and index == 1 and ctx.outage.get("stopped"):
                resume_after_outage(ctx, journey, transcript, deadline, partial(
                    run_steps, driver, process.pid, work / "phase-1-reconnected", journey.engine_outage,
                    deadline, driver_env(journey)))
                if not ctx.outage["started"]:
                    harness_error = harness_error or "the fixture Engine could not be started again"
            exited = process.poll() is not None
            ctx.snapshots.append({name: ctx.read_json(name) for name in PROFILE_FILES})
            if journey.id == "desktop-launch-at-login-from-menu-bar" and index == 0:
                ctx.login_items = login_items()
            if process is restarted:
                ended += desktops.end([process.pid], QUIT_SECONDS, KILL_SECONDS)
                ctx.exited_by_itself = exited
            else:
                ctx.exited_by_itself = stop(process) or exited
            restarted = None
            console.close()
            if journey.signin_fixture and index == 0:
                ctx.engine_log_offset = engine_log_size()
            if journey.update_from_previous and index == 0 and transcript.get("status") == "completed":
                ctx.update.update(wait_for_update(app, version, executable))
                # bug #1791: the restart is part of the update. Phase 1 reads the restarted app itself when it runs
                # on the journey's profile; the updater may start it without arguments, on the account's profile.
                # That app is quit, and phase 1 launches the updated bundle on the journey's profile.
                restarted = await_restart(desktops, executable, exit_bound(deadline, reserve=40))
                ctx.update["restart"] = None
                if restarted:
                    own_profile = desktop_process.uses_profile(restarted.pid, ctx.profile)
                    ctx.update["restart"] = {
                        "pid": restarted.pid, "started": utc(restarted.identity.started),
                        "version": bundle_version(app), "codesign_ok": ctx.update["codesign_ok"],
                        "journey_profile": own_profile}
                    if not own_profile:
                        ended += desktops.end([restarted.pid], QUIT_SECONDS, KILL_SECONDS)
                        restarted = None
            result["phases"].append({"index": index, "status": transcript.get("status", "missing"),
                                     "exited_by_itself": ctx.exited_by_itself})
            if journey.id in {"desktop-language-persists", "desktop-correct-malformed-invitation-input"}:
                identity, valid = bundle_identity(app, executable, version)
                valid = valid and identity == bound_identity and app.resolve() == bound_path
                result.setdefault("bundle_checks", []).append({
                    "phase": index, "boundary": "after-stop", **identity, "matches": valid})
                if not valid:
                    harness_error = "bundle identity or signature changed during phase"
            if transcript.get("status") != "completed" or harness_error:
                break
        window_end = utc()
        if journey.readback and not blocked and not harness_error and ctx.transcripts:
            try:
                ctx.readback = journey.readback(ctx)
            except (OSError, ValueError, KeyError, RuntimeError) as error:
                harness_error = f"HTTP readback: {type(error).__name__}: {error}"
        if journey.local_stdio:
            try:
                collect_stdio_evidence(ctx, window_start, window_end)
            except (OSError, KeyError, ValueError) as error:
                harness_error = harness_error or f"Desktop stdio evidence unavailable: {error}"
        ctx.app_log = log_window.collect(window_start, window_end)
        if connector_mapping:
            log = ctx.profile / "local/default/logs/engine.log"
            ctx.local_engine = local_connectors.engine_requests(log, window_start, window_end)
            (work / "local-engine-requests.jsonl").write_text("".join(json.dumps(r) + "\n" for r in ctx.local_engine))
        if server or connector_mapping:
            ctx.journal = receiver_module.read_journal(work / "receiver-journal.jsonl")
        if journey.http_readback and ctx.signin.get("status") == "observed_pending_relaunch":
            ctx.readback = http_readback(ctx, "feedback" if not journey.engine_outage else None, deadline)
            (work / "http-readback.json").write_text(json.dumps(ctx.readback, indent=1, ensure_ascii=False) + "\n")
        if not blocked and not harness_error and all(t.get("status") == "completed" for t in ctx.transcripts):
            try:
                assertions = journey.check(ctx) if journey.check else []
            except Exception as error:  # noqa: BLE001 - a broken check is a harness error, never a pass
                assertions = []
                harness_error = f"check raised {type(error).__name__}: {error}"
        else:
            assertions = []
            # A failed product assertion still gets its independent readbacks recorded.
            if any(t.get("status") == "assertion_failed" for t in ctx.transcripts) and journey.check:
                try:
                    assertions = journey.check(ctx)
                except Exception:  # noqa: BLE001
                    assertions = []
        if journey.local_stdio and not assertions and any(t.get("status") == "assertion_failed" for t in ctx.transcripts):
            harness_error = harness_error or "Desktop command assertion has no matching Engine or fixture readback"
        status, reason = classify(ctx.transcripts, assertions, blocked, harness_error)
        assertions = driver_assertions(ctx.legs) + assertions
    except Exception as error:  # noqa: BLE001
        # A launcher/setup failure is harness evidence, not a product verdict. Keep it
        # inside the case boundary so cleanup, redaction and the on-disk receipt run.
        status, reason = "inconclusive", f"journey execution raised {type(error).__name__}: {error}"
        assertions = driver_assertions(ctx.legs)
    finally:
        try:
            fixtures.close()
            if ctx.outage.get("stopped") and not ctx.outage.get("started"):
                # Never leave the shared fixture Engine down for the next journey.
                ctx.outage["started"] = engine_control("start", ctx.outage)
            if journey.local_stdio and hasattr(ctx, "stdio_args"):
                (work / "qa-node").unlink(missing_ok=True)
                (work / ctx.stdio_args[0]).unlink(missing_ok=True)
        finally:
            # bug #1791: a failing cleanup step or a process that does not end never keeps the others running.
            for process in owned_processes:
                try:
                    stop(process)
                except (OSError, subprocess.TimeoutExpired):
                    print(f"{journey.id}: process {process.pid} did not end", flush=True)
            ended += end_own(desktops, executable)
        if console:
            console.close()
        # Browsers opened through LaunchServices belong to the login session, not this run.
        if server:
            server.shutdown()
            server.server_close()
        if folder_root and folder_root.exists():
            shutil.rmtree(folder_root, ignore_errors=True)
        if update_root:
            shutil.rmtree(update_root, ignore_errors=True)
    console_raw = work / "console.raw"
    if console_raw.exists():
        try:
            cleaned = subprocess.run([sys.executable, str(ROOT / "qa/evidence.py"), "cli"],
                                     input=console_raw.read_bytes(), capture_output=True, timeout=60).stdout
        except subprocess.TimeoutExpired:
            cleaned = b""
        (work / "console.log").write_bytes(cleaned)
        console_raw.unlink()
    shutil.rmtree(work / "profile", ignore_errors=True)
    if journey.signin_fixture:
        # Fixture Engine requests of the whole journey (method, path, status), kept for the diagnosis.
        rows = engine_requests_since(0)
        (work / "fixture-engine-requests.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows))
    if status != "passed":
        # Accessibility dump of the failing step (texts the driver saw), for harness-vs-product review.
        dumps = [{"phase": name, "failed_step": t.get("failed_step")} for name, t, _ in ctx.legs
                 if t.get("failed_step")]
        if dumps:
            (work / "accessibility-dump.json").write_text(json.dumps(dumps, indent=1, ensure_ascii=False) + "\n")
    downscale(work, keep_png=status != "passed" or bool(journey.vault_plan))
    # bug #1589: the stopped Desktop may still be exiting; record its PID and the wait in this receipt.
    # An app the updater started only now is ended first (bug #1791).
    ended += end_own(desktops, executable)
    exit_wait = wait_for_exit(executable, exit_bound(hard_deadline or float("inf")))
    if status == "passed" and ((work / "profile").exists() or (folder_root and folder_root.exists())):
        status, reason = "inconclusive", "harness: owned files remain after teardown"
    result.update(
        status=status, reason=reason, finished=utc(timespec=precision), seconds=round(time.time() - started, 1),
        assertions=assertions, app_log=ctx.app_log, receiver_journal=ctx.journal,
        upstream_version=ctx.upstream_version, login_items=ctx.login_items, update=ctx.update or None,
        signin=ctx.signin or None, readback=ctx.readback or None,
        harness_actions=[action for t in ctx.transcripts for action in t.get("harness_actions", [])] or None,
        min_server=ctx.min_server,
        teardown={"profile_removed": not (work / "profile").exists(), "remaining_pids": exit_wait["remaining"],
                  "exit_wait": exit_wait, "folder_removed": not folder_root or not folder_root.exists(),
                  **({"ended": ended} if ended else {})},
        expected=journey.expected, action=journey.action, persona=journey.persona,
        basis=[{"file": f, "line": line, "quote": quote} for f, line, quote in journey.basis])
    if journey.id == "desktop-language-persists":
        result["language_diagnostics"] = language_diagnostics(ctx.transcripts)
    if journey.local_stdio and "stdio_ax_observation" in ctx.captures:
        result["stdio_ax_observation"] = ctx.captures["stdio_ax_observation"]
    result["diagnosis"] = diagnosis_module.diagnose(result, ctx.transcripts, work, [name for name, _, _ in ctx.legs])
    (work / "result.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    return result


def run_private_vault(journey, app, executable, driver, out, version, lan, hard_deadline, **desktops):
    """The profile, native diagnostics and unreviewed captures stay outside uploaded evidence."""
    target = out / journey.id
    target.mkdir(exist_ok=False)
    with tempfile.TemporaryDirectory(dir=os.environ["QA_RUNTIME"], prefix="vault-native-") as tmp:
        result = run_journey(journey, app, executable, driver, Path(tmp), version, lan, hard_deadline, **desktops)
        source = Path(tmp) / journey.id
        safe = {k: result[k] for k in ("id", "title", "started", "finished", "seconds", "status", "reason",
                                       "persona", "action", "expected", "basis", "assertions", "phases")}
        # A blocked journey launched nothing, so it has no teardown; the waits hold PIDs and seconds only (bug #1589).
        safe.update({k: result[k] for k in ("teardown", "exit_waits", "existing_pids", "leftovers_ended")
                     if k in result})
        safe["source"] = "signed_release"
        safe["desktop_version"] = version
        safe["fixture_sources"] = {"model": "scripted recording model", "website": "loopback vault fixtures"}
        for name in ("vault-scan.json", "vault-engine-requests.json", "fixture-journal.jsonl", vault_native.TRAIL):
            if (source / name).exists():
                shutil.copyfile(source / name, target / name)
        for name in ("redaction-login", "redaction-card", "redaction-card-comparison"):
            picture = source / (name + "-review.png")
            if picture.exists():
                shutil.copyfile(picture, target / picture.name)
        # A blocked receipt carries no diagnosis, so the ledger does not count it as a harness gap.
        if "diagnosis" in result:
            safe["diagnosis"] = dict(result["diagnosis"])
        if "artifacts" in safe.get("diagnosis", {}):
            safe["diagnosis"]["artifacts"] = diagnosis_module.artifacts(target)
        (target / "result.json").write_text(json.dumps(safe, indent=2) + "\n")
        return safe


def spec_result(result: dict):
    status = result["status"] if result["status"] in ("passed", "failed") else "inconclusive"
    subprocess.run([sys.executable, str(ROOT / "qa/spec-result.py"), "--case", result["id"], "--title", result["title"],
                    "--step", "nightly-desktop", "--action", result["action"], "--expected", result["expected"],
                    "--actual", json.dumps({"reason": result["reason"], "assertions": result["assertions"]},
                                           ensure_ascii=False)[:4000],
                    "--status", status, "--evidence", f"nightly/{result['id']}/result.json"], check=False, timeout=60)

    # Keep structural evidence outside the human summary's 4000-character limit.
    # The driver emits only bounded structure and exact synthetic allowlist labels.
    if result["id"] == "desktop-user-confirms-stdio-connector-in-local-workspace" and "stdio_ax_observation" in result:
        receipt = Path(os.environ["QA_RUNTIME"]) / "evidence" / "spec-results.json"
        payload = json.loads(receipt.read_text())
        case = next(item for item in payload["cases"] if item["id"] == result["id"])
        case["stdio_ax_observation"] = result["stdio_ax_observation"]
        receipt.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n")


def engine_control(action: str, record: dict, timeout: float = 90) -> bool:
    """Run `$QA_SIGNIN_ENGINE_CONTROL stop|start`; it returns once the fixture Engine is down or answers again."""
    command = os.environ.get("QA_SIGNIN_ENGINE_CONTROL")
    started = time.time()
    try:
        code = subprocess.run([command, action], capture_output=True, timeout=timeout).returncode if command else None
    except (OSError, subprocess.SubprocessError) as error:
        code = type(error).__name__
    record.setdefault("actions", []).append({"action": action, "exit": code, "at": utc(started),
                                             "seconds": round(time.time() - started, 1)})
    return code == 0


def run_steps(driver: Path, pid: int, directory: Path, steps: list, deadline: float, env: dict) -> dict:
    """Run driver steps on an already running process (no relaunch) and return the transcript."""
    directory.mkdir(parents=True, exist_ok=True)
    script = directory / "script.json"
    script.write_text(json.dumps(steps, indent=1))
    transcript = directory / "transcript.json"
    try:
        subprocess.run([str(driver), str(pid), str(script), str(transcript), str(directory)],
                       timeout=max(5, deadline - time.time() - 8), capture_output=True, env=env)
    except subprocess.TimeoutExpired:
        return {"status": "step_failed", "failed_step": {"op": "timeout"}}
    try:
        return json.loads(transcript.read_text())
    except (OSError, ValueError):
        return {"status": "step_failed", "failed_step": {"op": "transcript"}}


def resume_after_outage(ctx, journey, transcript: dict, deadline: float, observe) -> None:
    """Start the Engine again and keep the app running until the capture arrived or the reconnect bound is over."""
    ctx.outage["started"] = engine_control("start", ctx.outage)
    if not ctx.outage["started"] or transcript.get("status") != "completed":
        return
    started = time.time()
    waited = http_readback(ctx, None, deadline - RECONNECT_RESERVE_SECONDS, settle=RECONNECT_SECONDS)
    ctx.outage["reconnect"] = {"delivered": carries_nonce(ctx, waited["items"]),
                               "seconds": round(time.time() - started, 1)}
    resumed = observe()
    ctx.record("phase 1 reconnected", resumed, journey.engine_outage)
    ctx.captures.update(resumed.get("captures", {}))


def carries_nonce(ctx, items: list[dict] | None) -> bool:
    return items is not None and any(ctx.nonce in json.dumps(row, ensure_ascii=False) for row in items)


def http_readback(ctx, category: str | None, deadline: float, settle: float = 30) -> dict:
    """Read the Inbox over HTTP until the nonce appears, then once more so a late duplicate is counted."""
    key = os.environ.get("QA_SIGNIN_READBACK_KEY") or ""
    until = min(time.time() + settle, deadline - 5)
    items = None
    while True:
        items = tray_journeys.intake_items(ctx.signin_origin, key, category)
        found = carries_nonce(ctx, items)
        if found or time.time() >= until:
            break
        time.sleep(2)
    if items is not None and found:
        time.sleep(min(5, max(0, deadline - time.time() - 5)))
        items = tray_journeys.intake_items(ctx.signin_origin, key, category) or items
    return {"channel": "Engine HTTP API " + tray_journeys.ITEMS, "category": category, "nonce": ctx.nonce,
            "items": items}


def engine_log_size() -> int:
    path = os.environ.get("QA_SIGNIN_ENGINE_LOG")
    try:
        return Path(path).stat().st_size if path else 0
    except OSError:
        return 0


def engine_requests_since(offset: int) -> list[dict]:
    """request.completed rows of the fixture Engine log after `offset` (method, path, status only)."""
    path = os.environ.get("QA_SIGNIN_ENGINE_LOG")
    rows = []
    try:
        with open(path, "rb") as handle:
            handle.seek(offset)
            for line in handle.read().decode("utf-8", "replace").splitlines():
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if isinstance(event, dict) and event.get("action") == "request.completed":
                    rows.append({"method": event.get("method"), "path": vault_native.diagnostic_path(event.get("path")),
                                 "status": event.get("status")})
    except (OSError, TypeError):
        pass
    return rows


# Browsers the native sign-in driver can operate, in order of preference. Safari drops the fixture
# Engine's Secure session cookie on http://localhost (issue #13), so it is only the fallback.
SIGNIN_BROWSERS = (("com.google.Chrome", "Google Chrome"), ("org.chromium.Chromium", "Chromium"))
SAFARI = ("com.apple.Safari", "Safari")


def choose_signin_browser(installed: set[str]) -> dict:
    for bundle, _ in SIGNIN_BROWSERS:
        if bundle in installed:
            return {"bundle": bundle, "fallback": False}
    return {"bundle": SAFARI[0], "fallback": True, "fallback_reason": "neither Google Chrome nor Chromium is installed"}


def installed_browsers() -> set[str]:
    folders = (Path("/Applications"), Path.home() / "Applications")
    return {bundle for bundle, name in (*SIGNIN_BROWSERS, SAFARI)
            if bundle == SAFARI[0] or any((folder / f"{name}.app").is_dir() for folder in folders)}


def journal_requests(path: Path) -> tuple:
    """(size, rows_since) over a receiver journal, the request log of a needs_browser journey (bug #1589)."""
    return (lambda: len(receiver_module.read_journal(path)),
            lambda offset: receiver_module.read_journal(path)[offset:])


CDP_ENDPOINT = "http://127.0.0.1:9222"
CDP_READY_SECONDS = 30
# The first `open` after the default http(s) handler changed can fail while LaunchServices settles
# (#1611); later opens in the same run get through. Retry within a bounded number of attempts.
OPEN_ATTEMPTS = 4
OPEN_BACKOFF_SECONDS = (1, 2, 4)


def cdp_version(endpoint: str) -> dict:
    with urllib.request.urlopen(f"{endpoint}/json/version", timeout=2) as response:
        answer = json.loads(response.read())
    if not isinstance(answer, dict) or not answer.get("webSocketDebuggerUrl"):
        raise ValueError("CDP version answer has no webSocketDebuggerUrl")
    return answer


def wait_for_cdp(browser, endpoint: str, timeout: float = CDP_READY_SECONDS) -> dict:
    """Poll the CDP endpoint the sign-in driver attaches to until it answers, the browser exits or time runs out."""
    started = time.time()
    attempts = 0
    while True:
        exit_code = browser.poll()
        if exit_code is not None:
            return {"ready": False, "attempts": attempts,
                    "reason": f"prelaunched Chrome exited ({exit_code}) before its CDP endpoint answered"}
        attempts += 1
        try:
            answer = cdp_version(endpoint)
            return {"ready": True, "attempts": attempts, "seconds": round(time.time() - started, 1),
                    "browser": str(answer.get("Browser", ""))[:80]}
        except (OSError, ValueError):
            pass
        if time.time() - started >= timeout:
            return {"ready": False, "attempts": attempts,
                    "reason": f"Chrome CDP endpoint did not answer within {timeout} s"}
        time.sleep(0.25)


def open_in_default_browser(url: str, origin: str) -> list[dict]:
    """Hand `url` to the default http(s) handler via LaunchServices, as Desktop does; retry a failing open.

    Each attempt records the exit status and a bounded stderr excerpt with the local origin redacted.
    """
    attempts: list[dict] = []
    for index in range(OPEN_ATTEMPTS):
        result = subprocess.run(["/usr/bin/open", url], check=False, timeout=15,
                                stdin=subprocess.DEVNULL, capture_output=True, text=True)
        stderr = " ".join((result.stderr or "").replace(origin, "<local engine>").split())[:300]
        attempts.append({"exit": result.returncode, "stderr": stderr})
        if result.returncode == 0 or index == OPEN_ATTEMPTS - 1:
            break
        time.sleep(OPEN_BACKOFF_SECONDS[min(index, len(OPEN_BACKOFF_SECONDS) - 1)])
    return attempts


def browser_readiness_probe(work: Path, origin: str, bundle: str, owned_processes: list, requests=None) -> dict:
    """Verify LaunchServices reaches a harmless, unique fixture URL before Desktop starts.

    The probe intentionally uses no login route, credentials, or callback. Its only
    success signal is a new 404 request for its unique path in the fixture log
    (`requests`: (size, rows_since); the fixture Engine log by default).
    """
    log_size, requests_since = requests or (engine_log_size, engine_requests_since)
    suffix = os.urandom(12).hex()
    path = f"/qa-browser-preflight-{suffix}"
    out = work / "browser-preflight.json"
    control_path = f"/qa-browser-control-{os.urandom(12).hex()}"
    record: dict[str, object] = {"status": "inconclusive", "launchRequested": False,
                                 "fixtureRequestObserved": False, "urlIsHarmlessProbe": True}
    try:
        if bundle == "com.google.Chrome":
            chrome = next((folder / "Google Chrome.app/Contents/MacOS/Google Chrome"
                           for folder in (Path("/Applications"), Path.home() / "Applications")
                           if (folder / "Google Chrome.app/Contents/MacOS/Google Chrome").is_file()), None)
            if chrome is None:
                raise OSError("Google Chrome executable is unavailable")
            profile = Path(tempfile.mkdtemp(prefix="desktop-chrome-", dir=os.environ["RUNNER_TEMP"]))
            browser = subprocess.Popen([str(chrome), f"--user-data-dir={profile}", "--remote-debugging-port=9222",
                              "--no-first-run", "--no-default-browser-check", "about:blank"],
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             start_new_session=True)
            owned_processes.append(browser)
            record["browserPrelaunched"] = True
            record["cdpEndpoint"] = CDP_ENDPOINT
            record["cdp"] = wait_for_cdp(browser, CDP_ENDPOINT)
            if not record["cdp"]["ready"]:
                record["reason"] = record["cdp"]["reason"]
                out.write_text(json.dumps(record, indent=1) + "\n")
                return record
        control_offset = log_size()
        direct = subprocess.run(["/usr/bin/curl", "--silent", "--show-error", "--output", "/dev/null",
                                 "--write-out", "%{http_code}", f"{origin}{control_path}"],
                                check=False, timeout=15, capture_output=True, text=True)
        control_rows = []
        control_deadline = time.time() + 5
        while time.time() < control_deadline:
            control_rows = requests_since(control_offset)
            if any(row.get("method") == "GET" and row.get("path") == control_path for row in control_rows):
                break
            time.sleep(0.1)
        control = next((row for row in control_rows if row.get("method") == "GET" and row.get("path") == control_path), None)
        record["directControl"] = {"curlExit": direct.returncode, "httpStatus": direct.stdout.strip() or None,
                                   "request": control, "rowsAfterOffset": len(control_rows)}
        if control is None:
            record["reason"] = "fixture request log did not record the direct control"
            out.write_text(json.dumps(record, indent=1) + "\n")
            return record
        browser_offset = log_size()
        attempts = open_in_default_browser(f"{origin}{path}", origin)
        record["openAttempts"] = attempts
        if attempts[-1]["exit"] != 0:
            record["reason"] = (f"default browser readiness launch unavailable: /usr/bin/open exited "
                                f"{attempts[-1]['exit']} on {len(attempts)} attempts: "
                                f"{attempts[-1]['stderr'] or 'no stderr'}")
            out.write_text(json.dumps(record, indent=1) + "\n")
            return record
        record["launchRequested"] = True
        deadline = time.time() + 30
        browser_rows = []
        while time.time() < deadline:
            browser_rows = requests_since(browser_offset)
            request = next((row for row in browser_rows if row.get("method") == "GET" and row.get("path") == path), None)
            if request is not None:
                record.update(status="ready", fixtureRequestObserved=True, browserRequest=request,
                              rowsAfterBrowserOffset=len(browser_rows))
                break
            time.sleep(0.25)
        if record["status"] != "ready":
            record["reason"] = "default browser did not request the harmless fixture probe"
    except subprocess.TimeoutExpired:
        record["reason"] = "default browser readiness launch timed out"
    except (KeyError, OSError, subprocess.CalledProcessError) as error:
        record["reason"] = f"default browser readiness launch unavailable: {error}"
    out.write_text(json.dumps(record, indent=1) + "\n")
    return record


def prepare_signin_browser(work: Path, origin: str, owned_processes: list, requests=None) -> dict:
    """Make the chosen browser the default http(s) handler and record the choice in
    signin-browser.json. Chrome is required when installed; Safari only as the recorded fallback."""
    choice = choose_signin_browser(installed_browsers())
    choice["process"] = dict((*SIGNIN_BROWSERS, SAFARI))[choice["bundle"]]
    out = work / "signin-browser.json"
    if choice["bundle"] == "com.google.Chrome":
        # Skip Chrome's first-run window, which would take the focus from the sign-in tab.
        first_run = Path.home() / "Library/Application Support/Google/Chrome/First Run"
        first_run.parent.mkdir(parents=True, exist_ok=True)
        first_run.touch()
    try:
        subprocess.run([os.environ["QA_SIGNIN_DRIVER"], "--default-browser", choice["bundle"], str(out)],
                       timeout=60, capture_output=True)
        record = json.loads(out.read_text())
    except subprocess.TimeoutExpired:
        record = {"status": "inconclusive", "reason": f"setting {choice['bundle']} as default browser timed out"}
    except (KeyError, OSError, ValueError) as error:
        record = {"status": "inconclusive", "reason": f"default browser helper unavailable: {error}"}
    if record.get("status") != "ready" and "reason" not in record:
        record["reason"] = f"could not make {choice['bundle']} the default browser"
    record = {**choice, **record}
    if record.get("status") == "ready":
        probe = browser_readiness_probe(work, origin, str(choice["bundle"]), owned_processes, requests)
        record["preflight"] = probe
        if probe.get("status") != "ready":
            record["status"] = "inconclusive"
            record["reason"] = probe.get("reason", "default browser did not show the loopback readiness page")
    out.write_text(json.dumps(record, indent=1) + "\n")
    return record


def browser_signin(pid: int, ctx, work: Path, deadline: float) -> dict:
    """Submit the visible fixture form, then observe the native callback and profile."""
    out = work / "browser-signin.json"
    form = work / "browser-form.json"
    env = {**os.environ, "QA_DESKTOP_OIDC_ISSUER_ORIGIN": os.environ.get("QA_SIGNIN_IDP_ORIGIN", "")}
    try:
        subprocess.run(["node", str(ROOT / "qa/desktop/nightly/browser-signin-cdp.mjs"), "http://127.0.0.1:9222",
                        ctx.signin_origin, os.environ["QA_SIGNIN_IDP_ORIGIN"], str(form)],
                       env=env, timeout=max(10, min(180, deadline - time.time() - 60)), capture_output=True)
        receipt = json.loads(form.read_text())
        if receipt.get("status") != "confirmed":
            return receipt
        subprocess.run([os.environ["QA_SIGNIN_DRIVER"], str(pid), ctx.signin_origin, str(ctx.profile), str(out),
                        str(ROOT / "qa/desktop/normal-signin-navigation.json"), "--finish-browser"],
                       env=env, timeout=max(1, min(80, deadline - time.time())), capture_output=True)
    except ValueError:
        return {"status": "inconclusive", "reason": "browser sign-in receipt unreadable"}
    except subprocess.TimeoutExpired:
        return {"status": "inconclusive", "reason": "browser sign-in driver timed out"}
    except (KeyError, OSError) as error:
        return {"status": "inconclusive", "reason": f"browser sign-in driver unavailable: {error}"}
    try:
        return json.loads(out.read_text())
    except (OSError, ValueError):
        return {"status": "inconclusive", "reason": "browser sign-in driver wrote no result"}


def release_expectations() -> dict:
    commit = json.loads(os.environ.get("QA_RELEASE") or "{}").get("product_commit") or ""
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        return {}
    head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True,
                          timeout=30).stdout.strip()
    if head == commit:
        return expectations_module.check(ROOT, commit)
    paths = {expectations_module.CONTRACT, *(path for journey in catalog.JOURNEYS for path, _, _ in journey.basis)}
    with tempfile.TemporaryDirectory(prefix="desktop-expectations-") as tmp:
        for path in paths:
            url = f"https://raw.githubusercontent.com/MikeBild/subkit/{commit}/{path}"
            try:
                with urllib.request.urlopen(url, timeout=30) as response:
                    target = Path(tmp) / path
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(response.read())
            except urllib.error.HTTPError as error:
                if error.code != 404:
                    raise
        expected = expectations_module.check(Path(tmp), commit)
    if not expected["min_server"]:
        raise SystemExit("the release's Desktop sources could not be read")
    return expected


def skip_reason(journey, skips: dict, previous=None) -> str | None:
    """A journey is skipped, never failed, when its precondition does not exist on this release."""
    if journey.id in skips:
        return skips[journey.id]
    if journey.signin_fixture and not all(os.environ.get(k) for k in (
            "QA_SIGNIN_ORIGIN", "QA_SIGNIN_IDP_ORIGIN", "QA_SIGNIN_ENGINE_LOG", "QA_SIGNIN_DRIVER")):
        return "skipped: the bundled Engine sign-in fixture did not start in this run"
    if (((journey.http_readback or journey.device_readback or journey.app_ask or journey.website_runner)
            and not os.environ.get("QA_SIGNIN_READBACK_KEY")) or (
            journey.readback and not tray_capture.readback_available(os.environ, os.environ.get("QA_RUNTIME")))):
        return "skipped: the sign-in fixture provided no readback key for the independent HTTP readback"
    if journey.engine_outage and not os.environ.get("QA_SIGNIN_ENGINE_CONTROL"):
        return "skipped: the sign-in fixture cannot stop and restart its Engine (QA_SIGNIN_ENGINE_CONTROL)"
    if journey.update_from_previous and not os.environ.get("QA_UPDATE_FROM_RELEASE") and previous is None:
        return "skipped: no newer release than the catalog release to update to"
    return None


def signin_gate(journey, fixture: dict) -> dict | None:
    """bug #1566: a sign-in journey whose fixture could not start is blocked with the start error, never skipped."""
    if journey.signin_fixture and fixture.get("status") == "failed":
        return {"status": "blocked", "reason": fixture["reason"], "source": "signin_fixture"}
    return None


def record_result(result):
    try:
        spec_result(result)
    except subprocess.TimeoutExpired:
        print(f"Recording the spec result of {result['id']} exceeded 60 s", flush=True)


def blocked_receipt(journey, gate: dict) -> dict:
    """The receipt of a case that cannot run (vault_browser.precheck or Journey.blocked): blocked, never failed, never admitted.
    It carries no diagnosis, so ledger.finalize does not list it as a harness gap for the night audit."""
    return {"id": journey.id, "title": journey.title, "status": "blocked", "reason": gate["reason"],
            "source": gate["source"], "expected": journey.expected, "action": journey.action,
            "persona": journey.persona, "assertions": []}


def budget_gate(remaining: float, budget: int) -> dict | None:
    """bug #1796: a journey the run budget no longer reaches is blocked with that reason, never missing."""
    if remaining >= MIN_JOURNEY_SECONDS:
        return None
    return {"status": "blocked", "source": "run_budget",
            "reason": f"run budget used up: {max(0, int(remaining))} s of {budget} s left, "
                      f"a journey needs at least {MIN_JOURNEY_SECONDS} s to start"}


def write_result(out: Path, result: dict):
    """The receipt of a journey that run_journey did not write itself; the suite report reads only receipts."""
    folder = out / result["id"]
    folder.mkdir(exist_ok=True)
    (folder / "result.json").write_text(json.dumps(result, indent=1) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--shard")
    parser.add_argument("--only", nargs="*")
    parser.add_argument("--budget-seconds", type=int, default=1080)
    parser.add_argument("--list", action="store_true")
    args = parser.parse_args()
    journeys = catalog.by_id()
    ids = select(list(journeys), args.shard, args.only)
    if args.list:
        print(json.dumps({"count": len(ids), "ids": ids, "estimated_seconds": sum(journeys[i].timeout for i in ids)}, indent=1))
        return 0
    started = time.time()
    runtime = Path(os.environ["QA_RUNTIME"]).resolve()
    version = os.environ["QA_VERSION"]
    out = runtime / "evidence" / "nightly"
    out.mkdir(parents=True, exist_ok=True)
    apps = sorted(runtime.glob("*.app"))
    if len(apps) != 1:
        raise SystemExit("exactly one verified signed app bundle is required")
    app = apps[0].resolve()
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    preflight = {
        "source": "native-suite-preflight", "bundle_basename": app.name[:256],
        "expected_version": version[:256],
        "plist_version_repr": repr(info["CFBundleShortVersionString"])[:256],
        "plist_version_type": type(info["CFBundleShortVersionString"]).__name__,
        "matches": info["CFBundleShortVersionString"] == version,
    }
    (runtime / "evidence" / "desktop-preflight.json").write_text(json.dumps(preflight, indent=2) + "\n")
    print(json.dumps({"preflight": preflight}), flush=True)
    if info["CFBundleShortVersionString"] != version:
        raise SystemExit("installed bundle version differs from the resolved release")
    executable = info["CFBundleExecutable"]
    driver = runtime / "nightly-driver"
    env = {**os.environ, "QA_NATIVE_STAGE": "nightly-desktop"}
    subprocess.run(["bash", "qa/desktop/compile-swift-driver.sh", "qa/desktop/nightly/driver.swift", str(driver)],
                   cwd=ROOT, env=env, check=True, timeout=300)
    self_test = subprocess.run([str(driver), "--self-test"], capture_output=True, text=True, check=True, timeout=60)
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True,
                            timeout=30).stdout.strip()
    harness = {"schema_version": 1, "qa_commit": commit, "driver_self_test": json.loads(self_test.stdout),
               "files": {name: sha256(ROOT / name) for name in HARNESS_FILES},
               "shard": args.shard, "release": os.environ.get("QA_RELEASE_TAG"), "version": version}
    (out / f"harness-{(args.shard or 'all').replace('/', 'of')}.json").write_text(json.dumps(harness, indent=2) + "\n")
    lan = lan_address()
    results = []
    earlier = []  # the Desktop processes of every journey that ran, newest last (bug #1791)
    skips = json.loads(os.environ.get("QA_SKIP_JOURNEYS") or "{}")
    if not os.environ.get("QA_MIN_SERVER_VERSION") and "QA_SKIP_JOURNEYS" not in os.environ:
        expected = release_expectations()
        if expected.get("min_server"):
            os.environ["QA_MIN_SERVER_VERSION"] = expected["min_server"]
        skips = expected.get("skip") or {}
    fixture = signin_fixture.not_started()
    selected = [journeys[i] for i in ids if i not in skips]
    if signin_fixture.needed(selected, os.environ):
        print("::group::Start the bundled Engine sign-in fixture", flush=True)
        fixture = signin_fixture.start(runtime, app, version,
                                       timeout=min(480, max(60, args.budget_seconds - MIN_JOURNEY_SECONDS)),
                                       environ=signin_fixture.environment(selected, os.environ))
        if fixture["status"] == "ready":
            os.environ.update(signin_fixture.exported(fixture["env"], os.environ))
        print(json.dumps(signin_fixture.summary(fixture)), flush=True)
        print("::endgroup::", flush=True)
    try:
        for journey_id in ids:
            journey = journeys[journey_id]
            gate = {"status": "blocked", "reason": journey.blocked, "source": "journey_blocked"} if journey.blocked else None
            gate = gate or (signin_gate(journey, fixture) if journey_id not in skips else None)
            if journey.vault_plan and not gate:
                pin = json.loads((ROOT / "qa/coverage/release-pin.json").read_text())
                gate = vault_browser.precheck(journey_id, pin, version)
            if gate:
                blocked = blocked_receipt(journey, gate)
                write_result(out, blocked)
                results.append(blocked)
                continue
            previous = None
            deadline = started + args.budget_seconds
            used_up = budget_gate(deadline - time.time(), args.budget_seconds)
            if (not used_up and journey_id == update_source.CASE and journey_id not in skips
                    and not os.environ.get("QA_UPDATE_FROM_RELEASE") and update_source.hosted_update()):
                deadline = min(deadline, time.time() + journey.timeout)
                try:
                    previous = update_source.prepare(deadline)
                except (OSError, ValueError, subprocess.SubprocessError) as error:
                    results.append({"id": journey_id, "title": journey.title, "status": "inconclusive",
                                    "reason": f"predecessor verification failed ({type(error).__name__})",
                                    "action": journey.action, "expected": journey.expected, "assertions": []})
                    folder = out / journey_id
                    if folder.exists():
                        shutil.rmtree(folder)
                    folder.mkdir()
                    (folder / "result.json").write_text(json.dumps(results[-1], indent=1) + "\n")
                    record_result(results[-1])
                    continue
                if previous is None:
                    skips[journey_id] = "skipped: no matching signed predecessor or update prompt for this target"
            # Without time to look for a predecessor, only the budget is known to stop the update journey.
            undecided_update = used_up and journey_id == update_source.CASE and journey_id not in skips
            reason = None if undecided_update else skip_reason(journey, skips, previous)
            if reason:
                skipped = {"id": journey_id, "title": journey.title, "status": "skipped", "reason": reason}
                skipped["diagnosis"] = diagnosis_module.diagnose(skipped, [])
                write_result(out, skipped)
                results.append(skipped)
                print(json.dumps({"id": journey_id, "status": "skipped", "reason": reason}), flush=True)
                continue
            remaining = args.budget_seconds - (time.time() - started)
            gate = budget_gate(remaining, args.budget_seconds)
            if gate:
                results.append(blocked_receipt(journey, gate))
                write_result(out, results[-1])
                continue
            print(f"::group::{journey_id} (journey timeout {journey.timeout} s, {int(remaining)} s left in the run budget)",
                  flush=True)
            desktops = desktop_process.Desktops(journey_id)
            try:
                execute = run_private_vault if journey.vault_plan else run_journey
                result = execute(journey, app, executable, driver, out, version, lan,
                                 hard_deadline=deadline, desktops=desktops, earlier=tuple(earlier),
                                 **({"previous": previous} if previous else {}))
            except Exception as error:  # noqa: BLE001 - isolate one journey's harness crash from the rest
                detail = f": {error}" if isinstance(error, vault_native.CertificateSetupError) else ""
                reason = (f"vault setup or readback failed ({type(error).__name__}{detail})" if journey.vault_plan
                          else f"harness crash: {type(error).__name__}: {error}")
                result = {"id": journey_id, "title": journey.title, "status": "inconclusive",
                          "reason": reason, "action": journey.action,
                          "expected": journey.expected, "assertions": []}
                write_result(out, result)
            earlier.append(desktops)
            print(json.dumps({k: result.get(k) for k in ("id", "status", "reason", "seconds")}), flush=True)
            for row in result.get("leftovers_ended", []):
                print(f"Leftover Desktop process {row['pid']} of {row['journey']}: {row['ended']}", flush=True)
            print("::endgroup::", flush=True)
            results.append(result)
            if result["status"] not in ("not_run", "skipped"):
                record_result(result)
    finally:
        teardown = signin_fixture.stop(fixture)
        (runtime / "evidence" / "signin-fixture.json").write_text(json.dumps(
            {"status": fixture["status"], "reason": fixture.get("reason"), "teardown": teardown}, indent=1) + "\n")
    summary = {"schema_version": 1, "shard": args.shard, "started": utc(started), "finished": utc(),
               "seconds": round(time.time() - started, 1), "qa_commit": commit,
               "counts": {s: sum(r["status"] == s for r in results)
                          for s in ("passed", "failed", "inconclusive", "blocked", "not_run", "skipped")},
               "journeys": [{**{k: r.get(k) for k in ("id", "title", "status", "reason", "seconds", "diagnosis")},
                             **{k: r[k] for k in ("leftovers_ended",) if k in r}} for r in results]}
    (out / f"summary-{(args.shard or 'all').replace('/', 'of')}.json").write_text(json.dumps(summary, indent=2) + "\n")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        lines = [f"### Nightly Desktop {args.shard or ''}", "", "| Journey | Status | Seconds | Reason |", "|---|---|---|---|"]
        lines += [f"| {r['id']} | {r['status']} | {r.get('seconds', '')} | {str(r.get('reason', ''))[:120]} |" for r in results]
        lines += [f"\nBefore {r['id']}: Desktop process {row['pid']} left by {row['journey']}: {row['ended']}"
                  for r in results for row in r.get("leftovers_ended", [])]
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            stream.write("\n".join(lines) + "\n\n")
    return 1 if any(r.get("teardown", {}).get("profile_removed") is False
                    or r.get("teardown", {}).get("folder_removed") is False
                    or r.get("teardown", {}).get("remaining_pids") for r in results) else 0


if __name__ == "__main__":
    raise SystemExit(main())
