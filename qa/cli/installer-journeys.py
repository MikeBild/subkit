"""Replay against a resolver-verified mirror of the pinned release on Linux x64.

Usage: python installer-journeys.py MIRROR OUTPUT.json
The mirror must contain the released install.sh, signed checksums, Linux binary and notices.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
PIN = __import__("json").loads((__import__("pathlib").Path(__file__).resolve().parents[2] / "qa/coverage/release-pin.json").read_text())

MIRROR = Path(sys.argv[1]).resolve()
OUTPUT = Path(sys.argv[2])
ASSETS = {"subkit": "subkit-linux-x64", "subkit.LICENSE": "LICENSE",
          "subkit.THIRD_PARTY_NOTICES.txt": "THIRD_PARTY_NOTICES.txt"}
INSTALL = "install-pinned-cli-in-custom-directory"
RECOVER = "retain-working-cli-after-incomplete-release-mirror"

def stamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def observe(folder):
    return {name: {"sha256": digest(folder/name), "inode": (folder/name).stat().st_ino,
                   "mtime_ns": (folder/name).stat().st_mtime_ns} for name in ASSETS if (folder/name).is_file()}

def trial(goal):
    log = {"goal":goal, "started":stamp(), "calls":[], "readbacks":{}, "checks":{}}
    try:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            target = root/"chosen bin"
            source = root/"mirror"
            source.mkdir()
            home = root/"home"
            home.mkdir()
            for name in [*ASSETS.values(),"SHA256SUMS","SHA256SUMS.sig"]:
                (source/name).symlink_to(MIRROR/name)
            env = {"HOME":str(home),"PATH":os.defpath,"SUBKIT_VERSION":PIN["tag"],"SUBKIT_INSTALL_DIR":str(target),
                   "SUBKIT_DOWNLOAD_URL":source.as_uri(),"NO_UPDATE_CHECK":"1","NO_COLOR":"1"}
            expected = {line.split()[1].lstrip("*"):line.split()[0] for line in (source/"SHA256SUMS").read_text().splitlines()}
            def call(args):
                p = subprocess.run(args,env=env,cwd=root,capture_output=True,text=True,timeout=75)
                log["calls"].append({"at":stamp(),"argv":[str(x).replace(str(root),"<fixture>").replace(str(MIRROR),"<release>") for x in args],
                    "exit":p.returncode,"stdout":p.stdout.replace(str(root),"<fixture>"),
                    "stderr":p.stderr.replace(str(root),"<fixture>")})
                return p
            install = ["bash",MIRROR/"install.sh"]
            checks = log["checks"]
            if goal == RECOVER:
                target.mkdir()
                for name,asset in ASSETS.items():
                    shutil.copyfile(MIRROR/asset,target/name)
                (target/"subkit").chmod(0o755)
                baseline = call([target/"subkit","--version"])
                if baseline.returncode or baseline.stdout.strip() != PIN["tag"].removeprefix("v"):
                    raise RuntimeError("pre-existing fixture CLI did not start")
                before = observe(target)
                (source/"LICENSE").unlink()
                rejected = call(install)
                after = observe(target)
                log["readbacks"].update(before=before,after_rejection=after)
                checks["incomplete_delivery_rejected"] = rejected.returncode != 0 and "LICENSE" in rejected.stderr
                checks["all_installed_files_untouched"] = before == after
                recovered = call([target/"subkit","--version"]) if (target/"subkit").exists() else None
                checks["still_usable"] = bool(recovered and recovered.returncode == 0 and recovered.stdout.strip()==PIN["tag"].removeprefix("v"))
                (source/"LICENSE").symlink_to(MIRROR/"LICENSE")
            completed = call(install)
            checks["complete_install_accepted"] = completed.returncode == 0 and "signature: verified" in completed.stdout
            saved = observe(target)
            log["readbacks"]["final"] = saved
            checks["signed_files_installed"] = all(saved.get(n,{}).get("sha256")==expected[a] for n,a in ASSETS.items())
            version = call([target/"subkit","--version"]) if os.access(target/"subkit",os.X_OK) else None
            checks["fresh_process_version"] = bool(version and version.returncode == 0 and version.stdout.strip()==PIN["tag"].removeprefix("v"))
            checks["default_target_unused"] = not (home/".local/bin/subkit").exists()
            log["status"] = "passed" if all(checks.values()) else "failed"
    except (OSError,RuntimeError,subprocess.TimeoutExpired,KeyError) as exc:
        log.update(status="inconclusive",blocker=type(exc).__name__ + ": " + str(exc)[:180])
    log["finished"] = stamp()
    return log

results = []
for goal in [INSTALL,RECOVER]:
    row = {"first":trial(goal)}
    results.append(row)
    OUTPUT.write_text(json.dumps(results,indent=2))
    if row["first"]["status"]=="failed":
        row["retest"] = trial(goal)
        OUTPUT.write_text(json.dumps(results,indent=2))
