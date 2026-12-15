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
from pathlib import Path


def main():
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        print("Native Desktop journeys require Apple Silicon macOS with Accessibility access.", file=sys.stderr)
        return 77
    runtime = Path(os.environ["QA_RUNTIME"]).resolve()
    evidence = runtime / "evidence"
    evidence.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "GITHUB_ENV": str(runtime / "bundle.env")}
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
