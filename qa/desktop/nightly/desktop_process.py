"""Which Desktop processes belong to a journey (bug #1791).

A process ID alone proves nothing: the updater restarts the app under a new one, and macOS reuses old ones. A process
is a journey's own only when its executable path and its start time match what the journey launched or installed.
Everything else is foreign: it is never signalled, and it still blocks the journey.
"""
from __future__ import annotations

import calendar
import os
import signal
import subprocess
import time
from dataclasses import dataclass

POLL_SECONDS = 0.25


@dataclass(frozen=True)
class Identity:
    pid: int
    path: str
    started: int  # epoch seconds, the resolution of `ps -o lstart`


def _ps(pid: int, *columns: str) -> str:
    """One `ps` row in a fixed locale and time zone; empty when the process is gone or cannot be read."""
    try:
        result = subprocess.run(["ps", "-ww", "-p", str(pid), *(part for c in columns for part in ("-o", c + "="))],
                                capture_output=True, text=True, timeout=10,
                                env={**os.environ, "LC_ALL": "C", "TZ": "UTC"})
    except (OSError, subprocess.SubprocessError):
        return ""
    return result.stdout.strip() if result.returncode == 0 and result.stdout else ""


def parse_identity(pid: int, row: str) -> Identity | None:
    """`Thu Dec 31 08:00:00 2026 /path/SubKit.app/Contents/MacOS/SubKit`; macOS prints the full path as `comm`."""
    fields = row.split(None, 5)
    if len(fields) != 6:
        return None
    try:
        started = calendar.timegm(time.strptime(" ".join(fields[:5]), "%a %b %d %H:%M:%S %Y"))
    except ValueError:
        return None
    return Identity(pid, fields[5], started)


def identify(pid: int) -> Identity | None:
    return parse_identity(pid, _ps(pid, "lstart", "comm"))


def uses_profile(pid: int, profile) -> bool:
    return f"--user-data-dir={profile} " in _ps(pid, "args") + " "


class Restarted:
    """The app the updater started again, with the part of the Popen interface a phase needs."""

    def __init__(self, identity: Identity):
        self.identity, self.pid = identity, identity.pid

    def poll(self) -> int | None:
        return None if identify(self.pid) == self.identity else 0


class Desktops:
    """The Desktop processes of one journey."""

    def __init__(self, journey: str):
        self.journey = journey
        self.launched: list[Identity] = []
        self.installed: tuple[str, int] | None = None

    def launch(self, pid: int):
        identity = identify(pid)
        if identity:
            self.launched.append(identity)

    def install(self, executable, since: float):
        """The journey installed this bundle for itself: whatever runs from it since then is its own."""
        self.installed = (os.path.realpath(executable), int(since))

    def owns(self, identity: Identity) -> bool:
        if identity in self.launched:
            return True
        return bool(self.installed) and os.path.realpath(identity.path) == self.installed[0] \
            and identity.started >= self.installed[1]

    def own(self, pids: list[int]) -> list[Identity]:
        if not self.launched and not self.installed:
            return []
        return [identity for identity in map(identify, pids) if identity and self.owns(identity)]

    def end(self, pids: list[int], quit_seconds: float, kill_seconds: float) -> list[dict]:
        """Quit the journey's own processes among `pids`, then kill exactly those that stay. The identity is read
        again before every signal, so a reused process ID is never hit."""
        mine = self.own(pids)
        ended = {identity: "exited" for identity in mine}
        for sig, outcome, seconds in ((signal.SIGTERM, "quit", quit_seconds), (signal.SIGKILL, "killed", kill_seconds)):
            for identity in alive(mine):
                try:
                    os.kill(identity.pid, sig)
                    ended[identity] = outcome
                except OSError:
                    pass
            limit = time.monotonic() + seconds
            while alive(mine) and time.monotonic() < limit:
                time.sleep(POLL_SECONDS)
        remaining = alive(mine)
        return [{"pid": identity.pid, "started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(identity.started)),
                 "ended": "still running" if identity in remaining else ended[identity]} for identity in mine]


def alive(identities: list[Identity]) -> list[Identity]:
    return [identity for identity in identities if identify(identity.pid) == identity]
