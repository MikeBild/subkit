"""Release CLI ZIP journey on two freshly provisioned loopback engines."""
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from zipfile import ZipFile

import pexpect

root = Path(os.environ["QA_PACKAGE_RUNTIME"]).resolve()
root.mkdir(parents=True, exist_ok=True)
evidence = root / "evidence"
evidence.mkdir(exist_ok=True)
archive = evidence / "filtered.zip"
cli_binary = os.environ["QA_CLI"]
prefix = "qa-zip-"
category = prefix + "selected"
other_category = prefix + "other"
cases_file = evidence / "cases.json"
cases = json.loads(cases_file.read_text()) if cases_file.exists() else []


def save(name, value):
    (evidence / (name + ".json")).write_text(json.dumps(value, indent=2) + "\n")


def passed(case_id, expected, actual, receipts):
    cases.append({"id": case_id, "status": "passed", "expected": expected,
                  "actual": actual, "evidence": receipts})
    save("cases", cases)


class Workspace:
    def __init__(self, role):
        self.role = role
        self.base = os.environ[f"QA_{role.upper()}_BASE"]
        assert urlparse(self.base).hostname == "127.0.0.1"
        self.key_file = root / (role + "-operator-key")
        self.key = self.key_file.read_text() if self.key_file.exists() else None

    def api(self, path, method="GET", body=None):
        headers = {"Content-Type": "application/json"}
        if self.key:
            headers["Authorization"] = "Bearer " + self.key
        request = Request(self.base + path, method=method, headers=headers,
                          data=json.dumps(body).encode() if body is not None else None)
        try:
            with urlopen(request, timeout=30) as response:
                return json.load(response)
        except HTTPError as error:
            response = json.load(error)
            save("api-failure", {"workspace": self.role, "method": method, "path": path,
                                 "status": error.code, "code": response.get("code")})
            raise RuntimeError(f"{self.role} {method} {path}: {error.code} {response.get('code')} {response.get('message')}") from None

    def bootstrap(self):
        assert not self.key, "Use a fresh disposable workspace"
        result = self.api("/v1/bootstrap/complete", "POST", {
            "token": os.environ[f"QA_{self.role.upper()}_BOOTSTRAP"],
            "admin_email": f"qa-zip-{self.role}@subkit-qa.example",
            "tenant_name": f"QA ZIP {self.role}", "llm_provider": "mock", "llm_api_key": "mock",
        })
        self.key = result["api_key"]
        fd = os.open(self.key_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as stream:
            stream.write(self.key)

    def environment(self):
        return {**os.environ, "SUBKIT_API_KEY": self.key, "NO_UPDATE_CHECK": "1",
                "NO_COLOR": "1", "TERM": "xterm", "SUBKIT_DEBUG_FILE": str(root / "cli-debug.log"),
                "XDG_CONFIG_HOME": str(root / "profile")}

    def cli(self, *args, expected=0):
        command = [cli_binary, "packages", *args, "--engine-url", self.base, "--json"]
        result = subprocess.run(command, env=self.environment(), capture_output=True, text=True, timeout=90)
        if result.returncode != expected:
            raise RuntimeError(f"{self.role} {args[0]} returned {result.returncode}: {result.stderr}")
        return json.loads(result.stdout)

    def cancel(self):
        child = pexpect.spawn(cli_binary, ["packages", "import", str(archive), "--engine-url", self.base],
                              env=self.environment(), encoding="utf-8", timeout=90)
        transcript = []
        try:
            child.expect_exact("Apply this plan?")
            transcript.extend([child.before, child.after])
            child.send("\x03")
            child.expect(pexpect.EOF)
            transcript.append(child.before)
        finally:
            child.close()
            clean = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", "".join(transcript))
            (evidence / "cancel-prompt.txt").write_text(clean.replace("\r", ""))
        assert child.exitstatus == 0, (child.exitstatus, child.signalstatus)


def draft(name, steps):
    return {"name": name, "slug": name, "steps": steps}


def seed(source):
    fixtures = {}
    for slug, value in [("dependency", other_category), ("kind-decoy", category)]:
        fixtures[slug] = source.api("/v1/connectors", "POST", {
            "name": prefix + slug, "slug": prefix + slug, "driver": "http", "environment": "dev",
            "base_url": "https://package-qa.invalid", "auth_type": "none", "category": value,
        })
    for slug, value, steps in [
        ("report", category, [{"id": "read", "kind": "request", "connector_id": fixtures["dependency"]["id"],
                               "method": "GET", "path": "/unused"}]),
        ("category-decoy", other_category, [{"id": "result", "kind": "transform",
                                            "language": "javascript", "expression": "return 7;"}]),
    ]:
        fixtures[slug] = source.api("/v1/workflows/drafts", "POST",
                                    {"definition": draft(prefix + slug, steps), "category": value})
    fixtures["guide"] = source.api("/v1/skills", "POST", {
        "scope": "global", "title": prefix + "guide", "category": category,
        "body": "Use the synthetic report for package QA. No service calls.",
    })
    save("fixture", {name: {key: row[key] for key in ("id", "workflow_id", "version_id", "slug", "category") if key in row}
                     for name, row in fixtures.items()})


def export(source):
    exported = source.cli("export", "--out", str(archive), "--only", "workflow,skill", "--category", category)
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == exported["sha256"]
    with ZipFile(archive) as package:
        assert package.testzip() is None
        listing = package.namelist()
        manifest = json.loads(package.read("manifest.json"))
        for item in manifest["items"]:
            assert hashlib.sha256(package.read(item["path"])).hexdigest() == item["sha256"]
    expected = {("connector", prefix + "dependency@dev"), ("skill", prefix + "guide"),
                ("workflow", prefix + "report")}
    assert {(item["kind"], item["key"]) for item in manifest["items"]} == expected
    save("export", {**exported, "out": archive.name})
    save("manifest", manifest)
    save("zip-entries", listing)
    passed("filtered-zip", "Selected kinds and category plus required dependencies",
           {"included": sorted(expected), "sha256": exported["sha256"]},
           ["manifest.json", "export.json", "filtered.zip"])
    return exported


def rows(workspace, path):
    result = workspace.api(path)
    return result if isinstance(result, list) else result["items"]


def inventory(workspace):
    return {
        name: sorted(row["id"] for row in rows(workspace, path))
        for name, path in [("workflows", "/v1/workflows"), ("connectors", "/v1/connectors"),
                           ("skills", "/v1/skills"), ("files", "/v1/files"),
                           ("installs", "/v1/packages/installs")]
    }


def by_kind(items):
    return {item["kind"]: item for item in items}


def target_state(target, workflow, connector, skill):
    return {
        "workflow": target.api(f"/v1/workflows/{workflow}"),
        "draft": target.api(f"/v1/workflows/{workflow}/draft"),
        "history": target.api(f"/v1/workflows/{workflow}/history"),
        "connector": target.api(f"/v1/connectors/{connector}"),
        "skill": target.api(f"/v1/skills/{skill}"),
    }


def import_first(target):
    baseline = inventory(target)
    target.cancel()
    after_cancel = inventory(target)
    save("cancel-inventory", {"before": baseline, "after": after_cancel})
    for kind in ("workflows", "connectors", "skills", "installs"):
        assert baseline[kind] == after_cancel[kind], kind
    verify_staging(target)
    passed("cancel-preview", "Cancel leaves catalog and installs unchanged",
           {"catalog_unchanged": True, "installs_unchanged": True, "staged_archives": 1},
           ["cancel-prompt.txt", "cancel-inventory.json", "cancel-staged-archive.json"])
    installed = target.cli("import", str(archive), "--yes")
    save("first-import", installed)
    assert installed["plan"]["summary"]["create"] == 3
    assert installed["result"]["summary"]["create"] == 3
    assert installed["result"]["summary"]["failed"] == 0
    install_id = installed["result"]["install_id"]
    history = target.cli("installs")
    detail = target.cli("installs", install_id)
    save("first-install-history", history)
    save("first-install-detail", detail)
    assert any(row["id"] == install_id for row in history)
    item = by_kind(detail["items"])
    assert set(item) == {"workflow", "connector", "skill"}
    ids = [item[kind]["local_id"] for kind in ("workflow", "connector", "skill")]
    save("target-ids", ids)
    state = target_state(target, *ids)
    save("first-target-state", state)
    assert state["draft"]["definition"]["steps"][0]["connector_id"] == ids[1]
    assert state["workflow"]["current_version_id"] is None
    assert state["skill"]["status"] == "draft"
    after_apply = inventory(target)
    save("first-target-inventory", after_apply)
    for index, kind in enumerate(("workflows", "connectors", "skills")):
        assert set(after_apply[kind]) - set(baseline[kind]) == {ids[index]}
    passed("apply-and-read-back", "Three imported items with target-local references and one install",
           {"created": 3, "failed": 0, "install_id": install_id, "local_ids": ids},
           ["first-import.json", "first-install-detail.json", "first-target-state.json"])


def verify_staging(target):
    observed = json.loads((evidence / "cancel-inventory.json").read_text())
    staged, = set(observed["after"]["files"]) - set(observed["before"]["files"])
    request = Request(target.base + "/v1/packages/archives/" + staged,
                      headers={"Authorization": "Bearer " + target.key})
    with urlopen(request, timeout=30) as response:
        staged_digest = hashlib.sha256(response.read()).hexdigest()
    assert staged_digest == hashlib.sha256(archive.read_bytes()).hexdigest()
    save("cancel-staged-archive", {"file_id": staged, "sha256": staged_digest})


def repeat_and_conflict(target):
    ids = json.loads((evidence / "target-ids.json").read_text())
    workflow_id = ids[0]
    before = target_state(target, *ids)
    history = target.cli("installs")
    repeated = target.cli("import", str(archive), "--yes")
    save("identical-reimport", repeated)
    assert repeated["plan"]["summary"]["unchanged"] == 3
    assert repeated["result"] is None
    assert target_state(target, *ids) == before
    assert target.cli("installs") == history

    passed("identical-reimport", "Same archive is a no-op for object versions and install history",
           {"unchanged": 3, "same_versions": True, "same_installs": True},
           ["identical-reimport.json", "first-target-state.json"])
    definition = before["draft"]["definition"]
    local_definition = {**definition, "name": "QA ZIP report locally edited"}
    target.api(f"/v1/workflows/{workflow_id}/draft", "PUT", {
        "definition": local_definition, "expected_draft_version_id": before["draft"]["version_id"],
        "expected_current_version_id": None, "category": category,
    })
    edited = target_state(target, *ids)
    save("local-edit", edited)
    assert edited["draft"]["version_id"] != before["draft"]["version_id"]
    assert edited["draft"]["definition"]["name"] == local_definition["name"]
    conflict = target.cli("import", str(archive), "--yes")
    save("keep-local-conflict", conflict)
    assert by_kind(conflict["plan"]["items"])["workflow"]["action"] == "conflict"
    assert conflict["result"] is None
    assert target_state(target, *ids) == edited
    assert target.cli("installs") == history

    target.api(f"/v1/workflows/{workflow_id}/draft", "PUT", {
        "definition": definition, "expected_draft_version_id": edited["draft"]["version_id"],
        "expected_current_version_id": None, "category": category,
    })
    recovered = target_state(target, *ids)
    save("reconciled-target", recovered)
    assert recovered["draft"]["definition"] == definition
    assert recovered["draft"]["version_id"] != edited["draft"]["version_id"]
    matched = target.cli("import", str(archive), "--yes")
    save("reconciled-reimport", matched)
    assert matched["plan"]["summary"]["unchanged"] == 3
    assert matched["result"] is None
    assert target_state(target, *ids) == recovered
    assert target.cli("installs") == history
    passed("reconcile-local-conflict", "Local draft survives conflict and reconciliation clears the plan",
           {"version_id": recovered["draft"]["version_id"], "same_install_history": True,
            "unchanged_after_reconciliation": matched["plan"]["summary"]["unchanged"]},
           ["keep-local-conflict.json", "local-edit.json", "reconciled-target.json", "reconciled-reimport.json"])


if __name__ == "__main__":
    source, target = Workspace("source"), Workspace("target")
    assert source.base != target.base
    stage = sys.argv[1]
    if stage == "export":
        source.bootstrap()
        target.bootstrap()
        seed(source)
        export(source)
    elif stage == "import":
        import_first(target)
    elif stage == "repeat":
        repeat_and_conflict(target)
    elif stage == "check-staging":
        verify_staging(target)
    else:
        raise ValueError("Expected export, import, repeat, or check-staging")
