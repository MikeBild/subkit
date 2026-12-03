"""Fetch the exact SeaweedFS macOS/arm64 S3 fixture from its pinned upstream release.

No latest lookup, package manager or unsigned cache is used. The only executable
accepted is the archive whose GitHub release asset digest matches this source.
"""
from __future__ import annotations

import hashlib
import json
import os
import stat
import sys
import tarfile
from pathlib import Path
from urllib.request import Request, urlopen

VERSION = "4.55"
ASSET = "darwin_arm64.tar.gz"
SHA256 = "f2cc8368d4dc50265390803efd70e6ba77c242962902bd81a5e9520f0d262eca"
URL = f"https://github.com/seaweedfs/seaweedfs/releases/download/{VERSION}/{ASSET}"


def download(destination: Path) -> None:
    digest = hashlib.sha256()
    partial = destination.with_suffix(".partial")
    try:
        with urlopen(Request(URL, headers={"Accept": "application/octet-stream"}), timeout=90) as source, partial.open("wb") as out:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(chunk)
                out.write(chunk)
        if digest.hexdigest() != SHA256:
            raise RuntimeError("SeaweedFS archive digest mismatch")
        partial.replace(destination)
    finally:
        partial.unlink(missing_ok=True)


def extract(archive: Path, destination: Path) -> Path:
    with tarfile.open(archive, "r:gz") as tar:
        members = tar.getmembers()
        for member in members:
            path = Path(member.name)
            if path.is_absolute() or ".." in path.parts or member.issym() or member.islnk():
                raise RuntimeError("unsafe SeaweedFS archive member")
        weeds = [member for member in members if Path(member.name).name == "weed" and member.isfile()]
        if len(weeds) != 1:
            raise RuntimeError("SeaweedFS archive must contain exactly one weed executable")
        tar.extractall(destination, members=members)
        weed = destination / weeds[0].name
    weed.chmod(weed.stat().st_mode | stat.S_IXUSR)
    return weed


def main() -> None:
    runtime = Path(os.environ["QA_RUNTIME"]).resolve()
    if os.uname().sysname != "Darwin" or os.uname().machine != "arm64":
        raise RuntimeError("pinned SeaweedFS fixture is for macOS arm64 only")
    target = runtime / "tooling" / f"seaweedfs-{VERSION}"
    if target.exists():
        raise RuntimeError("refuse to reuse an unverified SeaweedFS fixture directory")
    target.mkdir(parents=True, mode=0o700)
    archive = target / ASSET
    download(archive)
    weed = extract(archive, target)
    info = {
        "component": "seaweedfs",
        "version": VERSION,
        "source": URL,
        "archive_sha256": SHA256,
        "binary_name": weed.name,
        "binary_sha256": hashlib.sha256(weed.read_bytes()).hexdigest(),
        "platform": "darwin-arm64",
    }
    evidence = runtime / "evidence"
    evidence.mkdir(parents=True, exist_ok=True)
    (evidence / "seaweedfs-provenance.json").write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    github_env = os.environ.get("GITHUB_ENV")
    if github_env:
        with open(github_env, "a", encoding="utf-8") as out:
            out.write(f"QA_S3_BINARY={weed}\n")
    print(json.dumps({"component": "seaweedfs", "version": VERSION, "verified": True}))


if __name__ == "__main__":
    main()
