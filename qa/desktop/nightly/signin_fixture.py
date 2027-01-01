"""Start and stop the bundled Engine sign-in fixture for the desktop-nightly suite (bug #1566).

Journeys with `signin_fixture=True` need QA_SIGNIN_ORIGIN, QA_SIGNIN_IDP_ORIGIN, QA_SIGNIN_ENGINE_LOG
and QA_SIGNIN_DRIVER. When a selected journey needs them and the caller did not provide them, run.py
starts the fixture here: the signed release's local Engine in server mode with a synthetic OIDC
identity provider (qa/desktop/bundled-server-oidc-fixture.sh), plus the native sign-in driver
(qa/desktop/normal-desktop-signin.swift). A fixture that cannot start yields a `failed` state whose
reason the affected journeys report as `blocked`.

bug #1581: once ready, the fixture also hands over QA_SIGNIN_READBACK_KEY (the bootstrap workspace API key
from bundled-server-oidc/config/readback-key) and QA_SIGNIN_ENGINE_CONTROL (bundled-server-oidc/engine-control,
which stops and restarts the fixture Engine on the same origin with the same data). `exported` applies them
only where the caller did not set them; `summary` is what may be printed, never the key.

States are plain dicts: {"status": "not_started"} | {"status": "ready", "env", "process", ...}
| {"status": "failed", "reason"}.
"""
from __future__ import annotations

import os
import shutil
import signal
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
KEYS = ("QA_SIGNIN_ORIGIN", "QA_SIGNIN_IDP_ORIGIN", "QA_SIGNIN_ENGINE_LOG", "QA_SIGNIN_DRIVER")
HANDOFF_KEYS = ("QA_SIGNIN_READBACK_KEY", "QA_SIGNIN_ENGINE_CONTROL")
FIXTURE = ["bash", "qa/desktop/bundled-server-oidc-fixture.sh"]
CLI_ASSET = "subkit-darwin-arm64"
PREFIX = "the bundled Engine sign-in fixture could not start: "
STOP_GRACE_SECONDS = 60


class FixtureError(Exception):
    """An expected start failure; its message becomes the journeys' blocked reason."""


def not_started() -> dict:
    return {"status": "not_started"}


def needed(selected, environ) -> bool:
    """A selected, runnable journey needs the fixture and the caller did not provide its values.

    bug #1589: needs_browser journeys need its native driver to make the default browser ready."""
    return (any((j.signin_fixture or j.needs_browser) and not j.blocked for j in selected)
            and not all(environ.get(key) for key in KEYS))


def failed(message: str) -> dict:
    return {"status": "failed", "reason": PREFIX + " ".join(message.split())[:400]}


def _run(step: str, command: list[str], env: dict, timeout: float) -> None:
    try:
        done = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise FixtureError(f"{step}: exceeded {int(timeout)} s") from None
    except OSError as error:
        raise FixtureError(f"{step}: {error.strerror or error}") from None
    if done.returncode:
        raise FixtureError(f"{step}: exit {done.returncode}: {_last_line(done.stderr or done.stdout)}")


def _last_line(text: str) -> str:
    lines = [line.strip() for line in (text or "").splitlines() if line.strip()]
    return lines[-1][:300] if lines else "no output"


def prepare_tools(runtime: Path, environ) -> dict:
    """The fixture's inputs: the signed release CLI, the pinned SeaweedFS binary and the native driver."""
    env = {**environ, "QA_RUNTIME": str(runtime)}
    tools = {}
    driver = runtime / "native-oidc-driver" / "driver"
    if not os.access(driver, os.X_OK):
        driver.parent.mkdir(parents=True, exist_ok=True)
        _run("native sign-in driver", ["bash", "qa/desktop/compile-swift-driver.sh",
                                       "qa/desktop/normal-desktop-signin.swift", str(driver)],
             {**env, "QA_NATIVE_STAGE": "signin-fixture"}, 300)
    tools["QA_SIGNIN_DRIVER"] = str(driver)
    cli = Path(environ.get("QA_CLI") or runtime / CLI_ASSET)
    if not os.access(cli, os.X_OK):
        _run("signed release CLI", ["python3", "qa/release.py", "download", CLI_ASSET], env, 300)
        cli.chmod(0o700)
    tools["QA_CLI"] = str(cli)
    weed = environ.get("QA_S3_BINARY")
    if not weed:
        handoff = runtime / "signin-fixture-tools.env"
        handoff.unlink(missing_ok=True)
        _run("SeaweedFS object store", ["python3", "qa/desktop/prepare-seaweedfs.py"],
             {**env, "GITHUB_ENV": str(handoff)}, 300)
        found = [line.split("=", 1)[1] for line in handoff.read_text().splitlines() if line.startswith("QA_S3_BINARY=")]
        if not found:
            raise FixtureError("SeaweedFS object store: no QA_S3_BINARY was handed over")
        weed = found[-1]
    tools["QA_S3_BINARY"] = weed
    return tools


def _ditto(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    _run("copy the signed app below QA_RUNTIME", ["ditto", str(source), str(target)], dict(os.environ), 300)


def fixture_app(runtime: Path, app: Path, copy=_ditto) -> Path:
    """The fixture only runs a bundle below QA_RUNTIME; a bundle on the read-only release mount is copied."""
    runtime, resolved = runtime.resolve(), app.resolve()
    if resolved.is_relative_to(runtime):
        return resolved
    target = runtime / "signin-fixture-app" / resolved.name
    copy(resolved, target)
    return target


def environment(selected, environ) -> dict:
    """The fixture writes its person and operator key for the Vault journeys only when one is selected."""
    return {**environ, **({"QA_VAULT_NIGHTLY": "1"} if any(j.vault_plan for j in selected) else {})}


def start(runtime: Path, app: Path, version: str, *, timeout: float, command=None, prepare=prepare_tools,
          environ=None) -> dict:
    """Start the fixture and wait until it is ready; never raises for an expected failure."""
    environ = dict(os.environ if environ is None else environ)
    runtime = runtime.resolve()
    try:
        tools = prepare(runtime, environ)
        bundle = fixture_app(runtime, app)
    except FixtureError as error:
        return failed(str(error))
    root = runtime / "bundled-server-oidc"
    ready_marker = runtime / "evidence" / "bundled-server-fixture.json"
    log = runtime / "signin-fixture.log"
    env = {**environ, **{k: v for k, v in tools.items() if k != "QA_SIGNIN_DRIVER"},
           "QA_RUNTIME": str(runtime), "QA_VERSION": version, "QA_DESKTOP_RELEASE_VERIFIED": "true",
           "QA_DESKTOP_APP": str(bundle)}
    try:
        with log.open("w") as stream:
            process = subprocess.Popen(command or FIXTURE, cwd=ROOT, env=env, stdin=subprocess.DEVNULL,
                                       stdout=stream, stderr=subprocess.STDOUT, start_new_session=True)
    except OSError as error:
        return failed(f"fixture process: {error.strerror or error}")
    state = {"status": "starting", "process": process, "log": str(log), "root": str(root),
             "app_copy": str(bundle) if bundle != app.resolve() else None}
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            stop(state)
            return failed(f"exit {process.returncode}: {_last_line(log.read_text(errors='replace'))}")
        if ready_marker.exists() and (root / "engine-origin").exists() and (root / "idp-origin").exists():
            env_out = {"QA_SIGNIN_ORIGIN": (root / "engine-origin").read_text().strip(),
                       "QA_SIGNIN_IDP_ORIGIN": (root / "idp-origin").read_text().strip(),
                       "QA_SIGNIN_ENGINE_LOG": str(root / "logs" / "engine.log"),
                       "QA_SIGNIN_DRIVER": tools["QA_SIGNIN_DRIVER"], **handoff(root)}
            return {**state, "status": "ready", "env": env_out}
        time.sleep(0.2)
    stop(state)
    return failed(f"not ready within {int(timeout)} s: {_last_line(log.read_text(errors='replace'))}")


def handoff(root: Path) -> dict:
    """The readback key and Engine control the fixture provides; a value it did not write is left out."""
    values = {}
    key = root / "config" / "readback-key"
    if key.is_file() and key.read_text().strip():
        values["QA_SIGNIN_READBACK_KEY"] = key.read_text().strip()
    control = root / "engine-control"
    if control.is_file() and os.access(control, os.X_OK):
        values["QA_SIGNIN_ENGINE_CONTROL"] = str(control)
    return values


def exported(env: dict, environ) -> dict:
    """The values to apply: the four base values belong together; a caller-set readback key or Engine
    control wins over the fixture's."""
    return {key: value for key, value in env.items() if key not in HANDOFF_KEYS or not environ.get(key)}


def summary(state: dict) -> dict:
    """A printable view of the state: names of the handed-over values, never their content."""
    return {"signin_fixture": state["status"], "reason": state.get("reason"),
            "handed_over": sorted(key for key in state.get("env", {}) if key in HANDOFF_KEYS)}


def stop(state: dict) -> dict:
    """Terminate the fixture (its own trap stops Engine, IdP, object store and PostgreSQL), then the rest
    of its process group. Idempotent."""
    process = state.pop("process", None)
    if process is None:
        return {"stopped": True, "started": False}
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=STOP_GRACE_SECONDS)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
    if state.get("app_copy"):
        shutil.rmtree(Path(state["app_copy"]).parent, ignore_errors=True)
    return {"stopped": process.poll() is not None, "started": True, "exit": process.returncode}
