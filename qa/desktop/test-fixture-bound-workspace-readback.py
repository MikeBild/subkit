#!/usr/bin/env python3
"""Remote regression contract for fixture-bound Desktop workspace readback.

This is intentionally a portable Python test.  It is queued for the managed
Linux mechanical preflight; it does not simulate macOS UI or claim a native
result.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from datetime import datetime, timezone


ROOT = Path(__file__).resolve().parents[2]
PRODUCER = ROOT / "qa/desktop/fixture-bound-workspace-readback.py"
INSTALLATION = "11111111-1111-4111-8111-111111111111"
PROFILE_ID = "profile-qa"
WORKSPACE = "22222222-2222-4222-8222-222222222222"
ACTOR = "33333333-3333-4333-8333-333333333333"


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def write_json(path: Path, value: dict, mode: int = 0o600) -> None:
    path.write_text(json.dumps(value), encoding="utf-8")
    os.chmod(path, mode)


def run(*args: str, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(PRODUCER), *args],
        text=True,
        capture_output=True,
        env=env,
        check=False,
    )


def fixture(root: Path) -> tuple[Path, Path, Path, dict[str, str]]:
    profile = root / "profile"
    profile.mkdir()
    write_json(profile / "profiles.json", {
        "activeProfileId": PROFILE_ID,
        "profiles": [{
            "id": PROFILE_ID,
            "serverOrigin": "http://127.0.0.1:39123",
            "installationId": INSTALLATION,
            "cockpitPath": f"/cockpit/i/{INSTALLATION}/",
        }],
    })
    state = root / "state.json"
    write_json(state, {
        "challenge": "fixture-signin-challenge",
        "expectedWorkspaceSha256": digest(WORKSPACE),
        "callbackRecord": {
            "installationSha256": digest(INSTALLATION),
            "profileIdSha256": digest(PROFILE_ID),
        },
        "relaunchAtNs": 1,
    })
    password = root / "fixture-password"
    password.write_text("ephemeral-only", encoding="utf-8")
    os.chmod(password, 0o600)
    psql = root / "psql"
    psql.write_text("#!/usr/bin/env bash\nprintf '%s\\n' \"$QA_FIXTURE_ROW\"\n", encoding="utf-8")
    os.chmod(psql, 0o700)
    log = root / "engine.log"
    context = root / "fixture-readback-context.json"
    write_json(context, {
        "schema_version": 1,
        "actor_subject": "qa-desktop-fixture-user",
        "engine_log": "engine.log",
        "postgres": {
            "psql": str(psql),
            "password_file": str(password),
            "port": 39124,
            "database": "postgres",
            "user": "subkit",
        },
    })
    env = {
        **os.environ,
        "QA_FIXTURE_ROW": "\t".join([INSTALLATION, WORKSPACE, ACTOR, "desktop", "true", "true"]),
    }
    return profile, state, context, env


def arm(root: Path, profile: Path, state: Path, env: dict[str, str]) -> Path:
    challenge = root / "challenge.json"
    result = run(
        "arm", "--runtime", str(root), "--profile", str(profile),
        "--origin", "http://127.0.0.1:39123", "--state", str(state),
        "--output", str(challenge), env=env,
    )
    assert result.returncode == 0, result.stderr
    assert json.loads(challenge.read_text())["status"] == "armed"
    return challenge


def observe(root: Path, profile: Path, state: Path, context: Path, challenge: Path,
            env: dict[str, str]) -> dict:
    output = root / "readback.json"
    result = run(
        "observe", "--runtime", str(root), "--profile", str(profile),
        "--origin", "http://127.0.0.1:39123", "--state", str(state),
        "--challenge", str(challenge), "--context", str(context),
        "--output", str(output), env=env,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(output.read_text())


def event(path: Path, request_path: str, timestamp: str | None = None, duration_ms: int = 0) -> None:
    path.write_text(json.dumps({
        "ts": timestamp or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "action": "request.completed", "method": "GET",
        "path": request_path, "status": 200, "duration_ms": duration_ms,
    }) + "\n", encoding="utf-8")


def test_verified_exact_fresh_request() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        profile, state, context, env = fixture(root)
        challenge = arm(root, profile, state, env)
        event(root / "engine.log", f"/cockpit/i/{INSTALLATION}/api/v1/cockpit/bootstrap")
        actual = observe(root, profile, state, context, challenge, env)
        assert actual["status"] == "verified"
        assert actual["workspaceSha256"] == digest(WORKSPACE)
        assert actual["installationSha256"] == digest(INSTALLATION)
        assert actual["raw_credentials_retained"] is False


def test_denies_other_installation_request() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        profile, state, context, env = fixture(root)
        challenge = arm(root, profile, state, env)
        event(root / "engine.log", "/cockpit/i/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/api/v1/cockpit/bootstrap")
        actual = observe(root, profile, state, context, challenge, env)
        assert actual["status"] == "inconclusive"
        assert actual["reason"] == "fresh_workspace_bootstrap_request_not_observed"


def test_denies_cached_pre_action_request() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        profile, state, context, env = fixture(root)
        (root / "engine.log").write_text(json.dumps({
            "ts": "2020-01-01T00:00:00Z", "action": "request.completed", "method": "GET",
            "path": f"/cockpit/i/{INSTALLATION}/api/v1/cockpit/bootstrap", "status": 200, "duration_ms": 0,
        }) + "\n", encoding="utf-8")
        challenge = arm(root, profile, state, env)
        actual = observe(root, profile, state, context, challenge, env)
        assert actual["status"] == "inconclusive"
        assert actual["reason"] == "fresh_workspace_bootstrap_request_not_observed"


def test_denies_request_started_before_arm():
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        profile, state, context, env = fixture(root)
        challenge = arm(root, profile, state, env)
        event(root / "engine.log", f"/cockpit/i/{INSTALLATION}/api/v1/cockpit/bootstrap", duration_ms=10000)
        actual = observe(root, profile, state, context, challenge, env)
        assert actual["reason"] == "fresh_workspace_bootstrap_request_not_observed"


def test_denies_wrong_workspace_row() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        profile, state, context, env = fixture(root)
        env["QA_FIXTURE_ROW"] = "\t".join([
            INSTALLATION, "44444444-4444-4444-8444-444444444444", ACTOR, "desktop", "true", "true",
        ])
        challenge = arm(root, profile, state, env)
        event(root / "engine.log", f"/cockpit/i/{INSTALLATION}/api/v1/cockpit/bootstrap")
        actual = observe(root, profile, state, context, challenge, env)
        assert actual["status"] == "inconclusive"
        assert actual["reason"] == "fixture_workspace_does_not_match_bootstrap_workspace"


def test_denies_unrelated_actor() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        profile, state, context, env = fixture(root)
        env["QA_FIXTURE_ROW"] = "\t".join([INSTALLATION, WORKSPACE, ACTOR, "desktop", "true", "false"])
        challenge = arm(root, profile, state, env)
        event(root / "engine.log", f"/cockpit/i/{INSTALLATION}/api/v1/cockpit/bootstrap")
        actual = observe(root, profile, state, context, challenge, env)
        assert actual["status"] == "inconclusive"
        assert actual["reason"] == "fixture_installation_row_not_verified"


if __name__ == "__main__":
    for name, value in sorted(globals().items()):
        if name.startswith("test_") and callable(value):
            value()
    print("fixture-bound workspace readback contract passed")
