#!/usr/bin/env python3
"""Exercise the real installation query over loopback PostgreSQL on managed Linux."""
import argparse
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import platform
import secrets
import socket
import subprocess
import tempfile
import time

IMAGE = "postgres:18.6-trixie@sha256:4ef4dbc939d61acea57712655ddb4b4ab27419c913f94cca0cd57cb3ea3c2280"
HERE = Path(__file__).resolve().parent
WORKSPACE = "10000000-0000-4000-8000-000000000001"
ACTOR = "20000000-0000-4000-8000-000000000001"
OTHER = "20000000-0000-4000-8000-000000000002"


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def run(args, **kwargs):
    return subprocess.run(args, check=True, capture_output=True, text=True, timeout=60, **kwargs).stdout.strip()


def install_id(number):
    return f"30000000-0000-4000-8000-{number:012d}"


def fixture_sql():
    # The queried tables retain the released column types, owner/workspace FKs,
    # identity uniqueness and installation kind/device constraints.
    return f"""
CREATE SCHEMA subkit;
CREATE TABLE subkit.tenants(id uuid PRIMARY KEY);
CREATE TABLE subkit.users(id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES subkit.tenants ON DELETE CASCADE);
CREATE TABLE subkit.user_identities(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES subkit.tenants ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES subkit.users ON DELETE CASCADE, provider_id text NOT NULL,
  issuer_url text, product_id text, subject text NOT NULL, email text NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (tenant_id,provider_id,subject), UNIQUE (tenant_id,user_id,provider_id)
);
CREATE TABLE subkit.cockpit_installations(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES subkit.tenants ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES subkit.users ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'browser' CHECK (kind IN ('browser','desktop')),
  device_id uuid, device_label text, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind='desktop' AND device_id IS NOT NULL AND device_label IS NOT NULL)
      OR (kind='browser' AND device_id IS NULL AND device_label IS NULL))
);
CREATE UNIQUE INDEX fixture_browser_key ON subkit.cockpit_installations(tenant_id,owner_user_id)
  WHERE revoked_at IS NULL AND kind='browser';
CREATE UNIQUE INDEX fixture_desktop_key ON subkit.cockpit_installations(tenant_id,owner_user_id,device_id)
  WHERE revoked_at IS NULL AND kind='desktop';
INSERT INTO subkit.tenants VALUES ('{WORKSPACE}');
INSERT INTO subkit.users VALUES ('{ACTOR}','{WORKSPACE}'), ('{OTHER}','{WORKSPACE}');
INSERT INTO subkit.user_identities(tenant_id,user_id,provider_id,subject,email) VALUES
  ('{WORKSPACE}','{ACTOR}','fixture','qa-desktop-fixture-user','matched@example.test'),
  ('{WORKSPACE}','{OTHER}','fixture','different-subject','other@example.test');
INSERT INTO subkit.cockpit_installations(id,tenant_id,owner_user_id,kind,device_id,device_label,revoked_at) VALUES
  ('{install_id(1)}','{WORKSPACE}','{ACTOR}','desktop',gen_random_uuid(),'Active',NULL),
  ('{install_id(2)}','{WORKSPACE}','{ACTOR}','desktop',gen_random_uuid(),'Revoked',now()),
  ('{install_id(3)}','{WORKSPACE}','{OTHER}','desktop',gen_random_uuid(),'Other',NULL),
  ('{install_id(4)}','{WORKSPACE}','{ACTOR}','browser',NULL,NULL,NULL);
"""


def test(output):
    if platform.system() != "Linux":
        raise SystemExit("Managed Linux is required")
    spec = importlib.util.spec_from_file_location("fixture_readback", HERE / "fixture-bound-workspace-readback.py")
    producer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(producer)
    name = "subkit-readback-" + secrets.token_hex(8)
    password = secrets.token_hex(24)
    receipt = {"schema_version": 1, "started_at": timestamp(), "postgres_image": IMAGE,
               "qa_ref": run(["git", "rev-parse", "HEAD"]), "cases": [], "exit_code": 1}
    port = None
    try:
        with tempfile.TemporaryDirectory(prefix="subkit-real-psql-") as directory:
            root = Path(directory)
            password_file = root / "password"
            password_file.write_text(password)
            password_file.chmod(0o600)
            run(["docker", "run", "-d", "--name", name, "--label", f"subkit.qa.disposable={name}",
                 "-p", "127.0.0.1::5432", "--tmpfs", "/fixture-db", "-e", "PGDATA=/fixture-db",
                 "-e", "POSTGRES_PASSWORD", "-e", "POSTGRES_DB=fixture", IMAGE],
                env={**os.environ, "POSTGRES_PASSWORD": password})
            port = int(run(["docker", "port", name, "5432/tcp"]).rsplit(":", 1)[1])
            psql_path = run(["docker", "exec", name, "find", "/usr/lib/postgresql", "-type", "f", "-path", "*/bin/psql"])
            libraries = run(["docker", "exec", name, "ldd", psql_path])
            pq_path, = [line.split()[2] for line in libraries.splitlines()
                        if line.split()[:2] == ["libpq.so.5", "=>"]]
            binary = root / "psql"
            run(["docker", "cp", f"{name}:{psql_path}", str(binary)])
            run(["docker", "cp", "-L", f"{name}:{pq_path}", str(root / "libpq.so.5")])
            old_library_path = os.environ.get("LD_LIBRARY_PATH")
            os.environ["LD_LIBRARY_PATH"] = str(root)
            try:
                receipt["psql_version"] = run([str(binary), "--version"])
                args = [str(binary), "-XAt", "-h", "127.0.0.1", "-p", str(port),
                        "-U", "postgres", "-d", "fixture", "-v", "ON_ERROR_STOP=1"]
                env = {**os.environ, "PGPASSWORD": password, "PGCONNECT_TIMEOUT": "2"}
                for _ in range(40):
                    ready = subprocess.run(args + ["-c", "SHOW server_version"], env=env,
                                           capture_output=True, text=True, timeout=4)
                    if ready.returncode == 0:
                        break
                    time.sleep(0.5)
                if ready.returncode:
                    raise RuntimeError("PostgreSQL fixture never accepted authenticated TCP")
                receipt["server_version"] = ready.stdout.strip()
                run(args, input=fixture_sql(), env=env)
                context = {"postgres": {"psql": str(binary), "password_file": str(password_file),
                                        "port": port, "user": "postgres", "database": "fixture"}}
                matched = {"workspace": WORKSPACE, "actor": ACTOR}
                for number, name_, expected in (
                    (1, "matched-active-desktop", matched), (2, "revoked-desktop", None),
                    (3, "wrong-actor", None), (4, "browser-kind", None), (5, "missing-installation", None),
                ):
                    actual = producer.query_installation(context, install_id(number))
                    receipt["cases"].append({"id": name_, "expected": expected, "actual": actual,
                                             "passed": actual == expected})
            finally:
                if old_library_path is None:
                    os.environ.pop("LD_LIBRARY_PATH", None)
                else:
                    os.environ["LD_LIBRARY_PATH"] = old_library_path
            receipt["exit_code"] = int(not all(case["passed"] for case in receipt["cases"]))
    except (OSError, subprocess.SubprocessError, RuntimeError, ValueError) as error:
        receipt["error"] = {"type": type(error).__name__, "exit_code": getattr(error, "returncode", None)}
        if isinstance(error, subprocess.CalledProcessError):
            receipt["error"]["command"] = error.cmd[:3]
            receipt["error"]["stderr"] = error.stderr.replace(password, "[redacted]")[:400]
    finally:
        removed = subprocess.run(["docker", "rm", "-fv", name], capture_output=True, text=True, timeout=30)
        remaining = run(["docker", "ps", "-aq", "--filter", f"label=subkit.qa.disposable={name}"])
        listening = False
        if port:
            with socket.socket() as client:
                client.settimeout(2)
                listening = client.connect_ex(("127.0.0.1", port)) == 0
        receipt["cleanup"] = {"docker_remove_exit": removed.returncode, "remaining_containers": int(bool(remaining)),
                              "loopback_listener_remaining": listening}
        if remaining or listening:
            receipt["exit_code"] = 1
        receipt["finished_at"] = timestamp()
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(receipt, indent=2) + "\n")
    return receipt["exit_code"]


def skip_unless(condition, reason):
    """Outside CI a missing platform prerequisite is an explicit, visible skip; in CI it fails."""
    if condition:
        return
    if os.environ.get("GITHUB_ACTIONS") == "true" or os.environ.get("QA_REQUIRE_PLATFORM_TESTS") == "1":
        raise SystemExit(f"Required test prerequisite missing: {reason}")
    print(f"SKIP {Path(__file__).name}: {reason}")
    raise SystemExit(0)


if __name__ == "__main__":
    import shutil as _shutil
    skip_unless(platform.system() == "Linux" and _shutil.which("docker") is not None,
                "needs managed Linux with Docker for disposable PostgreSQL (runs in the hosted Linux cloud tasks)")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    raise SystemExit(test(parser.parse_args().output))
