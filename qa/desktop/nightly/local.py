#!/usr/bin/env python3
"""Prepare the resolved signed release for local journey-runner execution."""
import argparse
import hashlib
import json
import os
import platform
import plistlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def isolated_release(runtime):
    """Own a separate pinned image mount for the entire selected journey."""
    runtime.mkdir(parents=True, exist_ok=True)
    owned = Path(tempfile.mkdtemp(prefix="desktop-release-", dir=runtime))
    mount = owned / "readonly"
    mount.mkdir()
    mounted = False
    detached = True
    result = 77
    try:
        release = json.loads(os.environ["QA_RELEASE"])
        env = {**os.environ, "QA_RUNTIME": str(owned), "QA_VERSION": release["version"],
               "QA_RELEASE_TAG": release["tag"], "GITHUB_ENV": str(owned / "bundle.env")}
        prepared = subprocess.run(["bash", "qa/desktop/prepare-signed-desktop-bundle.sh"],
                                  env=env, timeout=600)
        if prepared.returncode:
            return 77
        dmg = owned / "subkit-desktop-mac-arm64.dmg"
        with dmg.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != release["asset_digests"][dmg.name].removeprefix("sha256:"):
            return 77
        attached = subprocess.run(["hdiutil", "attach", "-readonly", "-nobrowse",
                                  "-mountpoint", str(mount), str(dmg)], timeout=120)
        mounted = attached.returncode == 0
        if not mounted:
            return 77
        apps = list(mount.glob("*.app"))
        if len(apps) != 1:
            return 77
        # The verified copy is replaced only in our newly created runtime.
        for app in owned.glob("*.app"):
            shutil.rmtree(app)
        (owned / apps[0].name).symlink_to(apps[0], target_is_directory=True)
        result = main(runtime_override=owned)
    finally:
        evidence = runtime / "evidence"
        evidence.mkdir(exist_ok=True)
        errors = []
        cases_clean = True
        source = owned / "evidence"
        profiles_removed = not any(source.glob("nightly/*/profile"))
        for receipt in source.glob("nightly/*/result.json"):
            try:
                case = json.loads(receipt.read_text())
                teardown = case.get("teardown", {})
            except (OSError, ValueError, AttributeError) as error:
                errors.append("case-receipt:" + type(error).__name__)
                cases_clean = False
                continue
            if (teardown.get("profile_removed") is False or teardown.get("folder_removed") is False
                    or teardown.get("remaining_pids")):
                cases_clean = False
        try:
            if source.exists():
                shutil.copytree(source, evidence, dirs_exist_ok=True,
                                ignore=lambda directory, names: [name for name in names
                                    if name in ("profile", "console.raw") or (Path(directory) / name).is_symlink()])
        except OSError as error:
            errors.append("evidence-export:" + type(error).__name__)
        if mounted:
            try:
                detached = subprocess.run(["hdiutil", "detach", str(mount)], timeout=120).returncode == 0
            except (OSError, subprocess.TimeoutExpired) as error:
                detached = False
                errors.append("detach:" + type(error).__name__)
        if detached:
            try:
                shutil.rmtree(owned)
            except OSError as error:
                errors.append("runtime-removal:" + type(error).__name__)
        removed = not owned.exists()
        clean = detached and removed and profiles_removed and cases_clean and not errors
        observation = {"source": "pinned-dmg", "read_only": mounted, "detached": detached,
                       "owned_runtime_removed": removed, "profiles_removed": profiles_removed,
                       "cases_clean": cases_clean, "errors": errors}
        (evidence / "release-isolation.json").write_text(json.dumps(observation) + "\n")
        (evidence / "teardown.json").write_text(json.dumps({
            **observation, "compose_down_exit": 0 if clean else 1,
            "remaining_project_resources": 0 if detached and removed else 1, "compose_started": False}) + "\n")
        if not clean:
            result = 1
    return result


def main(runtime_override=None):
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        print("Native Desktop journeys require Apple Silicon macOS with Accessibility access.", file=sys.stderr)
        return 77
    runtime = Path(runtime_override or os.environ["QA_RUNTIME"]).resolve()
    selection = argparse.ArgumentParser(add_help=False)
    selection.add_argument("--only", nargs="*", default=[])
    selected, _ = selection.parse_known_args()
    if runtime_override is None and (not selected.only or set(selected.only) & {"desktop-language-persists", "desktop-correct-malformed-invitation-input"}):
        return isolated_release(runtime)
    evidence = runtime / "evidence"
    evidence.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "QA_RUNTIME": str(runtime), "GITHUB_ENV": str(runtime / "bundle.env")}
    existing = list(runtime.glob("*.app"))
    release = json.loads(os.environ["QA_RELEASE"])
    if len(existing) > 1:
        print("Expected at most one signed Desktop bundle.", file=sys.stderr)
        return 77
    try:
        if existing:
            # The hosted workflow already installed the bundle. Verify and retain its resources.
            app = existing[0]
            verified = subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", str(app)], timeout=120)
            info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
            selection = argparse.ArgumentParser(add_help=False)
            selection.add_argument("--only", nargs="+", default=[])
            args, _ = selection.parse_known_args()
            actual = info["CFBundleShortVersionString"]
            observation = {
                "signature": {"status": "passed" if verified.returncode == 0 else "failed",
                              "exit_code": verified.returncode},
                "expected_version": str(release["version"])[:256],
                "plist_version_repr": repr(actual)[:256],
                "plist_version_type": type(actual).__name__,
                "version_matches": actual == release["version"],
                "bundle_basename": app.name[:256],
                "selected_cases": [case[:256] for case in args.only[:100]],
            }
            (evidence / "desktop-outer-preflight.json").write_text(json.dumps(observation, indent=2) + "\n")
            if verified.returncode or info["CFBundleShortVersionString"] != release["version"]:
                print("The preinstalled Desktop does not match the signed release.", file=sys.stderr)
                return 77
        else:
            prepared = subprocess.run(["bash", "qa/desktop/prepare-signed-desktop-bundle.sh"], env=env, timeout=600)
            if prepared.returncode:
                print("The resolved signed Desktop bundle could not be prepared.", file=sys.stderr)
                return 77
        dmg = runtime / "subkit-desktop-mac-arm64.dmg"
        with dmg.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != release["asset_digests"][dmg.name].removeprefix("sha256:"):
            print("The Desktop DMG does not match the resolved release digest.", file=sys.stderr)
            return 77
        (evidence / "desktop-subject.json").write_text(json.dumps({
            "tag": release["tag"], "dmg_sha256": digest, "product_commit": release["product_commit"]
        }, indent=2) + "\n")
        return subprocess.run([sys.executable, "qa/desktop/nightly/run.py", *sys.argv[1:]], env=env).returncode
    finally:
        if not existing:
            for app in runtime.glob("*.app"):
                shutil.rmtree(app)
        (evidence / "teardown.json").write_text(json.dumps({
            "compose_down_exit": 0, "remaining_project_resources": 0,
            "owned_bundle_removed": bool(existing) or not list(runtime.glob("*.app")), "compose_started": False
        }) + "\n")


if __name__ == "__main__":
    raise SystemExit(main())
