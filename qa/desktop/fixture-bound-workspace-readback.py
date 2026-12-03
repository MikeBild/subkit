#!/usr/bin/env python3
"""Produce a fail-closed, fixture-bound Desktop workspace readback.

This observer is deliberately separate from the native UI driver.  It never
reads a browser cookie, a macOS credential store, an OIDC code, or a raw
response body.  It may attest only when the disposable Engine log contains a
fresh successful Cockpit bootstrap request for the exact Desktop installation
and the fixture's private PostgreSQL read confirms the same synthetic OIDC
actor and workspace.

The context is private job state (mode 0600), not an uploaded artifact.  The
published receipt contains only SHA-256 correlations and request metadata.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixture_libpq import query_libpq

UUID_RE = re.compile(r"^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$", re.I)
ACTOR_SUBJECT = "qa-desktop-fixture-user"
BOOTSTRAP_PATH = "/api/v1/cockpit/bootstrap"


def sha(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def read_json(path: Path) -> dict | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def write_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.chmod(path, 0o600)


def scoped(path: Path, runtime: Path) -> Path:
    resolved = path.resolve(strict=False)
    try:
        resolved.relative_to(runtime)
    except ValueError as error:
        raise ValueError("path is outside QA_RUNTIME") from error
    return resolved


def private_regular_file(path: Path, runtime: Path) -> Path:
    resolved = scoped(path, runtime)
    try:
        mode = stat.S_IMODE(resolved.stat().st_mode)
    except OSError as error:
        raise ValueError("private fixture file is unavailable") from error
    if not resolved.is_file() or mode & 0o077:
        raise ValueError("private fixture file must be a mode-0600 regular file")
    return resolved


def valid_origin(value: str) -> bool:
    parsed = urlsplit(value)
    return (
        parsed.scheme == "http"
        and parsed.hostname in ("127.0.0.1", "localhost")
        and parsed.port is not None
        and 1 <= parsed.port <= 65535
        and not parsed.path
        and not parsed.query
        and not parsed.fragment
    )


def profile_record(profile: Path, origin: str) -> tuple[str, str] | None:
    store = read_json(profile / "profiles.json")
    if not store or not isinstance(store.get("profiles"), list):
        return None
    entries = [
        entry
        for entry in store["profiles"]
        if isinstance(entry, dict) and entry.get("serverOrigin") == origin
    ]
    if len(entries) != 1:
        return None
    entry = entries[0]
    profile_id = entry.get("id")
    installation_id = entry.get("installationId")
    cockpit_path = entry.get("cockpitPath")
    if (
        not isinstance(profile_id, str)
        or not profile_id
        or not isinstance(installation_id, str)
        or not UUID_RE.fullmatch(installation_id)
        or cockpit_path != f"/cockpit/i/{installation_id}/"
        or store.get("activeProfileId") != profile_id
    ):
        return None
    return profile_id, installation_id.lower()


def iso_ns(value: str) -> int | None:
    try:
        instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if instant.tzinfo is None:
        return None
    return int(instant.timestamp() * 1_000_000_000)


def fresh_bootstrap(log_path: Path, installation_id: str, armed_at_ns: int) -> tuple[int, int] | None:
    expected = f"/cockpit/i/{installation_id}{BOOTSTRAP_PATH}"
    count = 0
    latest = None
    latest_allowed_ns = time.time_ns() + 5_000_000_000
    try:
        lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return None
    for line in lines:
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        observed_at = iso_ns(event.get("ts", "")) if isinstance(event.get("ts"), str) else None
        duration = event.get("duration_ms")
        if (
            event.get("action") == "request.completed"
            and event.get("method") == "GET"
            and event.get("path") == expected
            and event.get("status") == 200
            and observed_at is not None
            and type(duration) is int and duration >= 0
            and armed_at_ns <= observed_at - duration * 1_000_000 <= observed_at <= latest_allowed_ns
        ):
            count += 1
            latest = observed_at
    return (count, latest) if latest is not None else None


def private_context_paths(context: dict, runtime: Path) -> bool:
    postgres = context.get("postgres")
    if not isinstance(postgres, dict):
        return False
    client = "libpq" if "libpq" in postgres else "psql"
    executable = postgres.get(client)
    password_file = postgres.get("password_file")
    if not isinstance(executable, str) or not isinstance(password_file, str):
        return False
    try:
        client_path = scoped(Path(executable), runtime)
        password_path = private_regular_file(Path(password_file), runtime)
    except ValueError:
        return False
    if not client_path.is_file() or (client == "psql" and not os.access(client_path, os.X_OK)):
        return False
    postgres[client] = str(client_path)
    postgres["password_file"] = str(password_path)
    return True


def query_installation(context: dict, installation_id: str) -> dict | None:
    postgres = context.get("postgres")
    if not isinstance(postgres, dict):
        return None
    psql = postgres.get("psql")
    libpq = postgres.get("libpq")
    password_file = postgres.get("password_file")
    port = postgres.get("port")
    database = postgres.get("database")
    user = postgres.get("user")
    if not (
        (isinstance(libpq, str) or isinstance(psql, str))
        and isinstance(password_file, str)
        and isinstance(port, int)
        and isinstance(database, str)
        and isinstance(user, str)
    ):
        return None
    password_path = Path(password_file)
    if not password_path.is_file():
        return None
    try:
        password = password_path.read_text(encoding="utf-8").strip()
    except OSError:
        return None
    if not password:
        return None
    sql = (
        "SELECT ci.id, ci.tenant_id, ci.owner_user_id, ci.kind, "
        "(ci.revoked_at IS NULL)::text AS active, "
        "EXISTS (SELECT 1 FROM subkit.user_identities ui "
        "WHERE ui.tenant_id = ci.tenant_id AND ui.user_id = ci.owner_user_id "
        "AND ui.subject = 'qa-desktop-fixture-user')::text AS expected_actor "
        "FROM subkit.cockpit_installations ci "
        f"WHERE ci.id = '{installation_id}'::uuid"
    )
    if isinstance(libpq, str):
        rows = query_libpq(libpq, {"host": "127.0.0.1", "port": str(port),
                                   "dbname": database, "user": user, "password": password,
                                   "connect_timeout": "3", "options": "-c statement_timeout=3000"}, sql)
    else:
        # An isolated psql adapter is used by the portable fault regression.
        env = {**os.environ, "PGPASSWORD": password}
        try:
            result = subprocess.run(
                [psql, "-X", "-A", "-t", "-F", "\t", "-h", "127.0.0.1", "-p", str(port),
                 "-U", user, "-d", database, "-v", "ON_ERROR_STOP=1", "-c", sql],
                check=False,
                capture_output=True,
                text=True,
                env=env,
                timeout=10,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
        if result.returncode != 0:
            return None
        rows = [line.split("\t") for line in result.stdout.splitlines() if line.strip()]
    if not rows or len(rows) != 1 or len(rows[0]) != 6:
        return None
    row = rows[0]
    if (
        row[0].lower() != installation_id
        or not UUID_RE.fullmatch(row[1])
        or not UUID_RE.fullmatch(row[2])
        or row[3] != "desktop"
        or row[4] != "true"
        or row[5] != "true"
    ):
        return None
    return {"workspace": row[1].lower(), "actor": row[2].lower()}


def failure(output: Path, reason: str, **extra: object) -> int:
    write_json(output, {
        "schema_version": 1,
        "suite": "fixture_bound_desktop_workspace_readback",
        "status": "inconclusive",
        "reason": reason,
        "raw_credentials_retained": False,
        "raw_identifiers_retained": False,
        **extra,
    })
    return 0


def arm(args: argparse.Namespace) -> int:
    profile = scoped(args.profile, args.runtime)
    state = read_json(args.state)
    record = profile_record(profile, args.origin)
    if not state or not record:
        return failure(args.output, "profile_or_signin_state_unavailable")
    profile_id, installation_id = record
    required = ("challenge", "expectedWorkspaceSha256", "callbackRecord", "relaunchAtNs")
    if not all(state.get(key) for key in required):
        return failure(args.output, "signin_state_not_ready_for_relaunch")
    callback_record = state["callbackRecord"]
    if callback_record.get("installationSha256") != sha(installation_id) or callback_record.get("profileIdSha256") != sha(profile_id):
        return failure(args.output, "profile_does_not_match_signed_callback_record")
    write_json(args.output, {
        "schema_version": 1,
        "status": "armed",
        "fixture_id": sha(str(args.runtime)),
        "origin": args.origin,
        "profilePathSha256": sha(str(profile)),
        "profileIdSha256": sha(profile_id),
        "installationSha256": sha(installation_id),
        "expectedWorkspaceSha256": state["expectedWorkspaceSha256"],
        "signinChallenge": state["challenge"],
        "nonce": secrets.token_hex(32),
        "armedAtNs": time.time_ns(),
        "raw_credentials_retained": False,
        "raw_identifiers_retained": False,
    })
    return 0


def observe(args: argparse.Namespace) -> int:
    challenge = read_json(args.challenge)
    state = read_json(args.state)
    if not challenge or not state:
        return failure(args.output, "challenge_or_signin_state_unavailable")
    profile = scoped(args.profile, args.runtime)
    record = profile_record(profile, args.origin)
    if not record:
        return failure(args.output, "profile_record_unavailable")
    profile_id, installation_id = record
    required = ("nonce", "armedAtNs", "expectedWorkspaceSha256", "signinChallenge",
                "profilePathSha256", "profileIdSha256", "installationSha256")
    if not all(challenge.get(key) for key in required):
        return failure(args.output, "challenge_contract_invalid")
    if (
        challenge["profilePathSha256"] != sha(str(profile))
        or challenge["profileIdSha256"] != sha(profile_id)
        or challenge["installationSha256"] != sha(installation_id)
        or challenge["expectedWorkspaceSha256"] != state.get("expectedWorkspaceSha256")
        or challenge["signinChallenge"] != state.get("challenge")
    ):
        return failure(args.output, "challenge_does_not_match_relaunched_profile")
    try:
        context_path = private_regular_file(args.context, args.runtime)
        context = read_json(context_path)
    except ValueError:
        return failure(args.output, "private_fixture_context_unavailable")
    if (
        not context
        or context.get("schema_version") != 1
        or context.get("actor_subject") != ACTOR_SUBJECT
        or not private_context_paths(context, args.runtime)
    ):
        return failure(args.output, "fixture_context_contract_invalid")
    root = context_path.parent
    log_rel = context.get("engine_log")
    if not isinstance(log_rel, str) or Path(log_rel).is_absolute():
        return failure(args.output, "fixture_engine_log_contract_invalid")
    log_path = (root / log_rel).resolve(strict=False)
    try:
        log_path.relative_to(root)
    except ValueError:
        return failure(args.output, "fixture_engine_log_outside_context")
    request = fresh_bootstrap(log_path, installation_id, challenge["armedAtNs"])
    if not request:
        return failure(args.output, "fresh_workspace_bootstrap_request_not_observed")
    database = query_installation(context, installation_id)
    if not database:
        return failure(args.output, "fixture_installation_row_not_verified")
    if sha(database["workspace"]) != challenge["expectedWorkspaceSha256"]:
        return failure(args.output, "fixture_workspace_does_not_match_bootstrap_workspace")
    observed_at_ns = max(request[1], time.time_ns())
    write_json(args.output, {
        "schema_version": 1,
        "suite": "fixture_bound_desktop_workspace_readback",
        "status": "verified",
        "httpStatus": 200,
        "challenge": challenge["signinChallenge"],
        "origin": args.origin,
        "profilePathSha256": challenge["profilePathSha256"],
        "profileIdSha256": challenge["profileIdSha256"],
        "installationSha256": challenge["installationSha256"],
        "workspaceSha256": sha(database["workspace"]),
        "actorSha256": sha(database["actor"]),
        "nonceSha256": sha(challenge["nonce"]),
        "observedAtNs": observed_at_ns,
        "request": {
            "method": "GET",
            "path_class": "cockpit_installation_bootstrap",
            "fresh_request_count": request[0],
        },
        "raw_credentials_retained": False,
        "raw_identifiers_retained": False,
    })
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("arm", "observe"))
    parser.add_argument("--runtime", required=True, type=Path)
    parser.add_argument("--profile", required=True, type=Path)
    parser.add_argument("--origin", required=True)
    parser.add_argument("--state", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--challenge", type=Path)
    parser.add_argument("--context", type=Path)
    args = parser.parse_args()
    args.runtime = args.runtime.resolve(strict=False)
    if not args.runtime.is_dir() or not valid_origin(args.origin):
        parser.error("runtime and exact disposable loopback origin are required")
    try:
        args.profile = scoped(args.profile, args.runtime)
        args.state = scoped(args.state, args.runtime)
        args.output = scoped(args.output, args.runtime)
        if args.challenge:
            args.challenge = scoped(args.challenge, args.runtime)
        if args.context:
            args.context = scoped(args.context, args.runtime)
    except ValueError as error:
        parser.error(str(error))
    if args.phase == "arm":
        return arm(args)
    if not args.challenge or not args.context:
        parser.error("observe requires --challenge and --context")
    return observe(args)


if __name__ == "__main__":
    raise SystemExit(main())
