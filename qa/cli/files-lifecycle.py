#!/usr/bin/env python3
"""Released CLI end-user journey: upload, read, list, download and delete one file.

Runs only in an isolated synthetic Compose workspace. It deliberately uses the
published CLI binary and public CLI commands, not engine-internal file calls.
"""
import errno
import hashlib
import json
import os
import pty
import select
import re
import secrets
import subprocess
import sys
import termios
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
RUNTIME = Path(os.environ.get("QA_RUNTIME", ROOT / ".runtime" / "files-lifecycle"))
EVIDENCE = RUNTIME / "evidence"
BASE = os.environ.get("QA_BASE", "http://127.0.0.1:" + os.environ.get("SUBKIT_HOST_PORT", "3000"))
PROJECT = os.environ.get("QA_PROJECT", "subkit-qa-files-lifecycle")
RELEASE = os.environ.get("QA_RELEASE_TAG", "unknown")
COMPOSE = None
sys.path.insert(0, str(ROOT / "qa" / "lib"))
from workspace_egress import allow_workspace_egress

def run(args, *, env=None, capture=False, check=True):
    return subprocess.run(args, cwd=ROOT, env=env, text=True, capture_output=capture, check=check)

def write_json(name, value):
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    target = EVIDENCE / name
    target.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")
    target.chmod(0o600)
    return target.name

def record(step, action, expected, actual, evidence, status="passed", *, case="released-cli-files-lifecycle"):
    run([sys.executable, "qa/spec-result.py",
         "--case", case,
         "--title", "Workspace user manages synthetic files through the released CLI",
         "--step", step, "--action", action, "--expected", expected,
         "--actual", actual, "--status", status, "--evidence", evidence],
        env=os.environ.copy())

def request_json(path, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    req = Request(BASE + path, data=data, headers=headers, method=method)
    with urlopen(req, timeout=30) as response:
        return response.status, json.load(response)

def wait_ready():
    for _ in range(90):
        try:
            with urlopen(Request(BASE + "/ready"), timeout=10) as response:
                if response.status == 200:
                    return
        except Exception:
            pass
        time.sleep(2)
    raise RuntimeError("isolated engine did not become ready")

def bootstrap():
    status, payload = request_json("/v1/bootstrap/status")
    if status != 200 or payload.get("pending") is not True:
        raise RuntimeError("expected a fresh isolated bootstrap")
    status, payload = request_json("/v1/bootstrap/complete", "POST", {
        "token": os.environ["SUBKIT_BOOTSTRAP_KEY"],
        "admin_email": "files-journey@subkit-qa.example",
        "tenant_name": "SubKit Files QA",
        "llm_provider": "mock",
        "llm_api_key": "mock",
    })
    key = payload.get("api_key")
    if status != 200 or not isinstance(key, str) or not key.startswith("wf_live_"):
        raise RuntimeError("bootstrap did not return a disposable API key")
    return key

def cli_env(key):
    home = RUNTIME / "home"
    home.mkdir(parents=True, exist_ok=True)
    return dict(os.environ, HOME=str(home), SUBKIT_ENGINE_URL=BASE, SUBKIT_API_KEY=key,
                NO_UPDATE_CHECK="1", NO_COLOR="1")

def cli_json(cli, key, *args):
    result = run([str(cli), *args, "--json"], env=cli_env(key), capture=True)
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise RuntimeError("released CLI did not emit JSON for " + " ".join(args)) from error

def file_http(file_id, key=None, *, content=False):
    path = "/v1/files/" + file_id + ("/content" if content else "")
    headers = {"Authorization": "Bearer " + key} if key else {}
    try:
        response = urlopen(Request(BASE + path, headers=headers), timeout=30)
    except HTTPError as error:
        response = error
    with response:
        return response.status, response.read()


def goal(case, action, expected, actual, passed):
    evidence = write_json(case + ".json", actual)
    record(case, action, expected, json.dumps(actual, sort_keys=True), evidence,
           "passed" if passed else "failed", case=case)
    return passed


def cancel_delete(cli, key, file_id):
    master, terminal = pty.openpty()
    try:
        termios.tcsetwinsize(terminal, (24, 100))
        with subprocess.Popen([str(cli), "files", "delete", file_id], cwd=ROOT,
                              env=cli_env(key), stdin=terminal, stdout=terminal,
                              stderr=terminal) as process:
            os.close(terminal)
            terminal = None
            output = bytearray()
            declined = False
            deadline = time.monotonic() + 15
            try:
                while time.monotonic() < deadline:
                    if not select.select([master], [], [], 0.25)[0]:
                        continue
                    try:
                        output.extend(os.read(master, 4096))
                    except OSError as error:
                        if error.errno != errno.EIO:  # Linux PTY reports EIO when the child closes it.
                            raise
                        break
                    plain = re.sub(rb"\x1b\[[0-?]*[ -/]*[@-~]", b"", output)
                    if not declined and f"delete {file_id}?".encode() in plain:
                        os.write(master, b"\x03")  # Cancel the prompt with Ctrl-C.
                        declined = True
                if process.poll() is None and time.monotonic() >= deadline:
                    process.kill()
                return process.wait(timeout=2), output.decode(errors="replace"), declined
            finally:
                if process.poll() is None:
                    process.kill()
    finally:
        os.close(master)
        if terminal is not None:
            os.close(terminal)



def exercise_engine_cursor_inventory(cli, key, fixtures):
    """Four ordinary uploads, then two fresh CLI processes follow the real cursor."""
    nonce = secrets.token_hex(8)
    expected = {}
    for index in range(4):
        name = f"cursor-inventory-{nonce}-{index}.txt"
        payload = f"real engine cursor fixture {index} {nonce}\n".encode()
        path = fixtures / name
        path.write_bytes(payload)
        response = cli_json(cli, key, "files", "upload", str(path), "--content-type", "text/plain")
        expected[response["id"]] = {"filename": name, "sha256": hashlib.sha256(payload).hexdigest()}
    first = cli_json(cli, key, "files", "list", "--limit", "2")
    cursor = first.get("next_cursor")
    second = cli_json(cli, key, "files", "list", "--limit", "2", "--cursor", cursor) if cursor else {}
    pages = [first, second]
    rows = [row for page in pages for row in page.get("items", []) if row.get("id") in expected]
    observed = {row.get("id"): {"filename": row.get("filename"), "sha256": row.get("sha256")} for row in rows}
    actual = {"created": expected, "first_page": first, "second_page": second,
              "observed": observed}
    passed = (len(first.get("items", [])) == len(second.get("items", [])) == 2
              and isinstance(cursor, str) and bool(cursor)
              and second.get("next_cursor") is None and observed == expected and len(rows) == 4)
    goal("files-real-engine-cursor-continuation",
         "Create four distinct files, list two, then start a new release CLI process with the returned cursor.",
         "Two pages expose each original file identity and filename exactly once.",
         actual, passed)
    for file_id in expected:
        run([str(cli), "files", "delete", file_id, "--force"], env=cli_env(key), capture=True)
    return passed


def exercise_edges(cli, key, source, file_id, digest):
    results = []
    original_content = source.read_bytes()
    second_content = original_content + b"Second synthetic revision.\n"
    second_dir = source.parent / "same-name"
    second_dir.mkdir()
    second_source = second_dir / source.name
    second_source.write_bytes(second_content)
    second = cli_json(cli, key, "files", "upload", str(second_source), "--content-type", "text/plain")
    second_id = second["id"]
    second_digest = hashlib.sha256(second_content).hexdigest()
    listed = cli_json(cli, key, "files", "list", "--limit", "100")
    rows = [row for row in listed["items"] if row["filename"] == source.name]
    same_name = {row["id"]: row["sha256"] for row in rows}
    first_http, first_bytes = file_http(file_id, key, content=True)
    second_http, second_bytes = file_http(second_id, key, content=True)
    results.append(goal("files-duplicate-display-name", "Upload different bytes with the same basename and read both IDs independently.",
                        "Two list rows have distinct IDs and hashes; each HTTP download matches its fixture.",
                        {"rows": same_name, "http": [first_http, second_http],
                         "expected_hashes": [digest, second_digest],
                         "download_hashes": [hashlib.sha256(first_bytes).hexdigest(),
                                             hashlib.sha256(second_bytes).hexdigest()]},
                        file_id != second_id and len(rows) == 2 and same_name == {file_id: digest, second_id: second_digest}
                        and (first_http, first_bytes) == (200, original_content)
                        and (second_http, second_bytes) == (200, second_content)))

    name = "renamed-" + source.name
    patched = cli_json(cli, key, "files", "patch", second_id, "--filename", name)
    meta_status, meta_body = file_http(second_id, key)
    meta = json.loads(meta_body)
    byte_status, renamed_bytes = file_http(second_id, key, content=True)
    results.append(goal("files-rename-preserves-content", "Rename the second file through CLI patch and read metadata and bytes through HTTP.",
                        "The same ID has the new filename and original SHA-256; downloaded bytes are unchanged.",
                        {"cli": {k: patched.get(k) for k in ("id", "filename", "sha256")},
                         "http": meta_status, "metadata": {k: meta.get(k) for k in ("id", "filename", "sha256")},
                         "content_status": byte_status, "content_hash": hashlib.sha256(renamed_bytes).hexdigest()},
                        meta_status == byte_status == 200 and meta.get("id") == patched.get("id") == second_id
                        and meta.get("filename") == patched.get("filename") == name
                        and meta.get("sha256") == second_digest and renamed_bytes == second_content))

    exit_code, terminal, prompt = cancel_delete(cli, key, second_id)
    cancel_status, cancel_bytes = file_http(second_id, key, content=True)
    results.append(goal("files-interactive-delete-cancel", "Cancel the delete confirmation with Ctrl-C in a Linux PTY.",
                        "The CLI reports cancellation and the same bytes remain retrievable.",
                        {"exit": exit_code, "prompt_seen": prompt, "terminal": terminal, "http": cancel_status,
                         "content_hash": hashlib.sha256(cancel_bytes).hexdigest()},
                        exit_code == 0 and prompt and "cancelled" in terminal and (cancel_status, cancel_bytes) == (200, second_content)))

    auth_checks = {endpoint: file_http(second_id, content=(endpoint == "content"))[0]
                   for endpoint in ("metadata", "content")}
    results.append(goal("files-unauthenticated-access", "Fetch an existing file's metadata and bytes with no API key.",
                        "Both requests return 401.", auth_checks, set(auth_checks.values()) == {401}))

    observations = []
    for attempt in range(2):
        probe = source.parent / f"unconfirmed-{attempt}.txt"
        probe.write_bytes(original_content + f"Unconfirmed delete probe {attempt}\n".encode())
        probe_id = cli_json(cli, key, "files", "upload", str(probe))["id"]
        before, _ = file_http(probe_id, key, content=True)
        before_list = cli_json(cli, key, "files", "list", "--limit", "100")
        deleted = subprocess.run([str(cli), "files", "delete", probe_id], cwd=ROOT,
                                 env=cli_env(key), stdin=subprocess.DEVNULL, capture_output=True,
                                 text=True, timeout=30)
        after, _ = file_http(probe_id, key, content=True)
        after_list = cli_json(cli, key, "files", "list", "--limit", "100")
        observations.append({"id": probe_id, "before_http": before, "after_http": after,
                             "listed_before": any(row["id"] == probe_id for row in before_list["items"]),
                             "listed_after": any(row["id"] == probe_id for row in after_list["items"]),
                             "exit": deleted.returncode, "stdout": deleted.stdout, "stderr": deleted.stderr})
        probe.unlink()
    results.append(goal("files-unconfirmed-non-tty-delete", "Invoke file deletion with stdin closed and without --force, twice.",
                        "An unconfirmed destructive operation leaves the file listed and retrievable.",
                        {"observations": observations},
                        all(row["before_http"] == row["after_http"] == 200 and row["listed_before"] and row["listed_after"]
                            for row in observations)))
    second_source.unlink()
    second_dir.rmdir()
    return all(results)


def main():
    global COMPOSE
    RUNTIME.mkdir(parents=True, exist_ok=True)
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    required = ("SUBKIT_IMAGE", "SUBKIT_BOOTSTRAP_KEY", "SUBKIT_DB_PASSWORD", "MASTER_KEY", "QA_RELEASE_TAG")
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        raise SystemExit("required isolated-runner environment missing: " + ", ".join(missing))
    run(["bash", "qa/release.sh", "docker-compose.yml"])
    COMPOSE = ["docker", "compose", "-p", PROJECT, "-f", str(RUNTIME / "docker-compose.yml")]
    if override := os.environ.get("QA_COMPOSE_OVERRIDE"):
        COMPOSE.extend(["-f", override])
    fixture_dir = tempfile.TemporaryDirectory(prefix="file-fixtures-", dir=RUNTIME)
    fixtures = Path(fixture_dir.name)
    try:
        run([*COMPOSE, "up", "--detach", "--wait", "--wait-timeout", "360"],
            env={**os.environ, "SUBKIT_ALLOW_MOCK": "1"})
        wait_ready()
        key = bootstrap()
        allow_workspace_egress(BASE, key)
        run(["bash", "qa/release.sh", "subkit-linux-x64"])
        cli = RUNTIME / "subkit-linux-x64"
        cli.chmod(0o700)

        # Run before the ordinary lifecycle seed exists: the unfiltered public
        # inventory contains exactly this fixture's four files, so two real
        # pages have a deterministic complete scope.
        cursor_passed = exercise_engine_cursor_inventory(cli, key, fixtures)

        nonce = secrets.token_hex(12)
        filename = "journey-file-" + nonce + ".txt"
        content = ("SubKit released CLI file lifecycle\nnonce=" + nonce + "\n").encode()
        source = fixtures / filename
        source.write_bytes(content)
        source.chmod(0o600)
        digest = hashlib.sha256(content).hexdigest()

        uploaded = cli_json(cli, key, "files", "upload", str(source), "--content-type", "text/plain")
        file_id = uploaded.get("id")
        if not isinstance(file_id, str) or not file_id.startswith("fid_"):
            raise RuntimeError("upload response lacks a file id")
        if (uploaded.get("filename"), uploaded.get("size_bytes"), uploaded.get("content_type"), uploaded.get("sha256")) != (filename, len(content), "text/plain", digest):
            raise RuntimeError("upload metadata does not match synthetic file")
        write_json("files-upload.json", {"id": file_id, "filename": filename, "size_bytes": len(content),
                                          "content_type": uploaded.get("content_type"), "sha256": uploaded.get("sha256")})
        record("upload", "Upload a synthetic text file with released CLI files upload.",
               "CLI returns a file id and matching filename, MIME type and byte size.",
               "Returned " + file_id + " with " + str(len(content)) + " bytes and text/plain metadata.",
               "files-upload.json")

        metadata = cli_json(cli, key, "files", "get", file_id)
        if metadata.get("id") != file_id or metadata.get("filename") != filename:
            raise RuntimeError("files get did not return the uploaded file")
        if metadata.get("size_bytes") != len(content) or metadata.get("content_type") != "text/plain":
            raise RuntimeError("files get metadata differs from upload")
        if metadata.get("sha256") != digest:
            raise RuntimeError("files get sha256 differs from local synthetic bytes")
        write_json("files-get.json", {"id": file_id, "filename": filename, "size_bytes": len(content),
                                       "content_type": metadata.get("content_type"), "sha256": metadata.get("sha256"),
                                       "status": metadata.get("status")})
        record("get-metadata", "Read file metadata by its returned id through released CLI files get.",
               "Exact filename, size, MIME type and SHA-256 are returned.",
               "Metadata matched the independently computed SHA-256 and upload fields.",
               "files-get.json")

        listed = cli_json(cli, key, "files", "list", "--limit", "100")
        items = listed.get("items", [])
        matches = [item for item in items if item.get("id") == file_id]
        if len(matches) != 1 or matches[0].get("filename") != filename or matches[0].get("sha256") != digest:
            raise RuntimeError("independent files list did not contain uploaded file")
        write_json("files-list.json", {"row": matches[0], "count": len(items)})
        record("independent-list", "List files through released CLI files list independently of the upload response.",
               "The uploaded file id occurs once with the original filename.",
               "The list contained " + file_id + " as " + filename + ".",
               "files-list.json")

        downloaded = fixtures / "downloaded.txt"
        run([str(cli), "files", "download", file_id, "--output", str(downloaded), "--quiet"], env=cli_env(key))
        received = downloaded.read_bytes()
        if received != content:
            raise RuntimeError("downloaded bytes differ from the uploaded synthetic file")
        write_json("files-download.json", {"id": file_id, "bytes": len(received),
                                            "sha256": hashlib.sha256(received).hexdigest(), "exact_match": True})
        record("download-content", "Download the file with released CLI files download and compare exact bytes.",
               "Downloaded SHA-256 equals the locally generated synthetic content SHA-256.",
               "Downloaded " + str(len(received)) + " bytes with an exact SHA-256 match.",
               "files-download.json")

        edges_passed = exercise_edges(cli, key, source, file_id, digest)

        run([str(cli), "files", "delete", file_id, "--force"], env=cli_env(key), capture=True)
        after_delete = cli_json(cli, key, "files", "list", "--limit", "100")
        still_listed = any(item.get("id") == file_id for item in after_delete["items"])
        listing = goal("files-delete-removes-live-list-entry", "Soft-delete with --force and list files again.",
                       "The deleted ID does not appear in the ordinary live list.",
                       {"id": file_id, "listed_after_delete": still_listed}, not still_listed)

        file_path = fixtures / "deleted-download.txt"
        deleted_cli = run([str(cli), "files", "download", file_id, "--output", str(file_path)],
                          env=cli_env(key), capture=True, check=False)
        metadata_status, _ = file_http(file_id, key)
        content_status, content_bytes = file_http(file_id, key, content=True)
        actual = {"id": file_id, "metadata_http": metadata_status, "content_http": content_status,
                  "original_hash": digest,
                  "http_content_hash": hashlib.sha256(content_bytes).hexdigest() if content_status == 200 else None,
                  "download_exit": deleted_cli.returncode, "download_error": deleted_cli.stderr,
                  "output_created": file_path.exists(),
                  "cli_download_hash": hashlib.sha256(file_path.read_bytes()).hexdigest() if file_path.exists() else None}
        blocked = goal("files-deleted-content-inaccessible",
                       "Fetch content directly and download with the CLI after successful soft deletion.",
                       "The old ID rejects content retrieval and the CLI creates no output file.", actual,
                       content_status == 404 and deleted_cli.returncode != 0 and not file_path.exists())
        if not (cursor_passed and edges_passed and listing and blocked):
            raise SystemExit("One or more independent file goals failed; see spec-results.json")
    finally:
        try:
            run([*COMPOSE, "down", "--volumes", "--remove-orphans"])
        finally:
            fixture_dir.cleanup()

if __name__ == "__main__":
    main()
