"""Resolve a signed predecessor only for the current stable Desktop release."""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DMG = "subkit-desktop-mac-arm64.dmg"


def version(tag):
    if not isinstance(tag, str) or not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
        raise ValueError("stable version tag expected")
    return tuple(map(int, tag[1:].split(".")))


def previous(target, latest, releases):
    identity = (target["release_id"], target["tag"], target["published_at"])
    if identity != (latest["id"], latest["tag_name"], latest["published_at"]):
        return None
    current = version(target["tag"])
    if target["tag"] != "v" + target["version"]:
        raise ValueError("target tag and version disagree")
    stable = [r for r in releases if not r["draft"] and not r["prerelease"]
              and r["published_at"] < target["published_at"]
              and re.fullmatch(r"v\d+\.\d+\.\d+", r["tag_name"])
              and version(r["tag_name"]) < current]
    return max(stable, key=lambda r: version(r["tag_name"]), default=None)



CASE = "desktop-auto-update-from-previous-release-keeps-settings"
DIALOG = "Version {version} installs when you restart or quit SubKit."
READY = "Version {version} is downloaded. Restart SubKit to install it."


def hosted_update():
    return (os.environ.get("QA_EXECUTION_HOST") == "github-actions-journeys"
            and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
            and os.environ.get("RUNNER_OS") == "macOS"
            and bool(os.environ.get("QA_RELEASE")))


def matching_copy(copy, wanted):
    # Accept only the predecessor's English values under the actual keys.
    literal = r'"(?:[^"\\]|\\.)*"'
    for key, expected in wanted:
        entry = rf'^\s*"{re.escape(key)}"\s*:\s*\{{\s*de:\s*{literal},\s*en:\s*({literal}),?\s*\}}'
        values = re.findall(entry, copy, re.MULTILINE)
        if len(values) != 1 or json.loads(values[0]) != expected:
            return False
    return True


def matching_prompt(copy):
    """"dialog" for a predecessor that asks by itself, "settings" for one that only offers the restart."""
    restart = ("updates.restart", "Restart now")
    if matching_copy(copy, (("updates.ready.body", DIALOG), restart, ("updates.later", "Later"))):
        return "dialog"
    if matching_copy(copy, (("updates.state.ready", READY), restart)) and '"updates.ready.body"' not in copy:
        return "settings"
    return None


def steps_for(phases, prompt):
    """The steps marked as dialog steps only exist while the predecessor opens that dialog."""
    return [[step for step in phase if prompt == "dialog" or not step.get("update_dialog")] for phase in phases]


def resolve(target, api, verify, copy_at):
    latest = api("releases/latest")
    if target["tag"] != latest["tag_name"]:
        return None
    row = previous(target, latest, api("releases?per_page=100"))
    if row is None:
        return None
    meta = verify(row)
    if (meta["release_id"] != row["id"] or meta["tag"] != row["tag_name"] or
            meta["published_at"] != row["published_at"] or meta["artifact_scope"] != "native-macos" or
            meta["tag"] != "v" + meta["version"] or not re.fullmatch(r"[a-f0-9]{40}", meta["product_commit"]) or
            not re.fullmatch(r"sha256:[a-f0-9]{64}", meta["asset_digests"][DMG])):
        raise ValueError("signed predecessor does not match the selected release")
    # The predecessor owns the prompt, not the release installed after restart.
    prompt = matching_prompt(copy_at(meta["product_commit"]))
    if prompt is None:
        return None
    if api("releases/latest")["id"] != target["release_id"]:
        raise ValueError("the latest release changed while preparing the update")
    return {**meta, "update_prompt": prompt}


def prepare(deadline):
    # Bound discovery, signed resolution, source lookup and final release check together.
    remaining = min(120, deadline - time.time() - 30)
    if remaining <= 0:
        raise TimeoutError("no time left to resolve the predecessor")
    with tempfile.TemporaryDirectory(prefix="desktop-predecessor-") as tmp:
        env = dict(os.environ, QA_RUNTIME=tmp, GITHUB_OUTPUT=str(Path(tmp) / "output"))
        for key in ("GITHUB_STEP_SUMMARY", "QA_RELEASE_CACHE", "QA_RELEASE_ASSET_SIZES"):
            env.pop(key, None)
        subprocess.run([sys.executable, str(Path(__file__).resolve())], env=env, cwd=ROOT, check=True,
                       timeout=remaining, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        return json.loads((Path(tmp) / "previous.json").read_text())


def proof(meta):
    return {"tag": meta["tag"], "commit": meta["product_commit"], "dmg_sha256": meta["asset_digests"][DMG]}


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT / "qa"))
    import release

    target = json.loads(os.environ["QA_RELEASE"])
    if (target.get("subject") != "release" or target.get("version") != os.environ.get("QA_VERSION")
            or target.get("tag") != os.environ.get("QA_RELEASE_TAG")):
        raise ValueError("installed Desktop target differs from the release")

    def verify(row):
        release.resolve_published(row, native_only=True)
        return json.loads((release.EVIDENCE / "release.json").read_text())

    def copy_at(commit):
        url = f"https://raw.githubusercontent.com/{release.PRODUCT}/{commit}/apps/desktop/src/shared/i18n.ts"
        with urllib.request.urlopen(url, timeout=20) as response:
            return response.read().decode("utf-8")

    meta = resolve(target, release.api, verify, copy_at)
    (release.RUNTIME / "previous.json").write_text(json.dumps(meta))
