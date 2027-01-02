"""Harness inputs shared by the macOS producer and Linux receipt verifier."""
import hashlib
import re
import subprocess
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]

HARNESS_FILES = ("qa/desktop/nightly/provenance.py", "qa/desktop/nightly/driver.swift", "qa/desktop/nightly/journeys.py", "qa/desktop/nightly/run.py",
                 "qa/desktop/nightly/receiver.py", "qa/desktop/nightly/local_connectors.py", "qa/desktop/nightly/expectations.py",
                 "qa/desktop/nightly/diagnosis.py", "qa/desktop/nightly/tray_journeys.py", "qa/desktop/nightly/personal_browser.py",
                 "qa/desktop/nightly/app_ask.py", "qa/desktop/nightly/terminal_ask.py", "qa/desktop/nightly/relaunch_ask.py",
                 "qa/desktop/nightly/website_runner.py", "qa/desktop/nightly/desktop_process.py",
                 "qa/desktop/compile-swift-driver.sh", "qa/lib/fixtures/env-dump-mcp.mjs")
HARNESS_FILES += ("qa/desktop/nightly/update_source.py", "qa/release.py")
HARNESS_FILES += tuple("qa/desktop/nightly/" + name for name in (
    "vault_browser.py", "vault_fixtures.py", "vault_model.py", "vault_session.py", "vault_verdicts.py", "vault_grammar.py",
    "vault_native.py", "vault_trace.py", "vault_readback.py", "vault_chat.mjs", "vault_creation.mjs", "vault_handover.mjs", "vault_late_approval.mjs", "vault_pending.mjs", "vault_redaction.py",
    "vault_reference.mjs", "vault_pixels.mjs", "vault_codes.mjs", "vault_snapshot.mjs", "vault_code_pair.mjs", "vault_payments.py", "vault_binding.py", "tray_capture.py"))
HARNESS_FILES += ("qa/lib/vault-values.mjs", "qa/lib/security-code-oracle.mjs", "qa/desktop/fixture_libpq.py", "qa/desktop/configure-runtime-oidc.sh",
                  "qa/desktop/bundled-server-oidc-fixture.sh", "qa/desktop/fixture-engine-supervisor.sh",
                  "qa/desktop/nightly/signin_fixture.py")


@lru_cache(maxsize=8)
def committed_digests(repository, commit):
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=repository, stderr=subprocess.DEVNULL)
    try:
        if git("cat-file", "-t", commit).strip() != b"commit":
            return None
        return {path: hashlib.sha256(git("cat-file", "blob", f"{commit}:{path}")).hexdigest()
                for path in HARNESS_FILES}
    except subprocess.CalledProcessError:
        return None


def verified(manifest):
    commit = manifest.get("qa_commit")
    files = manifest.get("files")
    if not isinstance(commit, str) or not re.fullmatch(r"[a-f0-9]{40}", commit) or not isinstance(files, dict):
        return False
    expected = committed_digests(ROOT, commit)
    return bool(expected and all(files.get(path) == digest for path, digest in expected.items()))
