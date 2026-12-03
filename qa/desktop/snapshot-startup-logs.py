#!/usr/bin/env python3
"""Snapshot the documented macOS Electron log directory before one app launch."""
import argparse
import json
import os
import stat as stat_module
import re
import time
from pathlib import Path

from startup_log_identity import boundary_digest, root_identity

LOG_NAME = re.compile(r"subkit\.log(?:\.[1-4])?$")


def files(log_dir: Path):
    if not log_dir.is_dir():
        return [], []
    rows, rejected = [], []
    for path in log_dir.iterdir():
        if not LOG_NAME.fullmatch(path.name):
            continue
        if path.is_symlink() or not path.is_file():
            rejected.append({"name": path.name, "reason": "not_regular_file"})
            continue
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as handle:
            stat = os.fstat(handle.fileno())
            if not stat_module.S_ISREG(stat.st_mode):
                raise ValueError("unsafe Desktop log file")
            fingerprint = boundary_digest(handle, stat.st_size)
        rows.append({
            "name": path.name,
            "device": stat.st_dev,
            "inode": stat.st_ino,
            "size": stat.st_size,
            "mtime_ns": stat.st_mtime_ns,
            "boundary_sha256": fingerprint,
        })
    return sorted(rows, key=lambda row: row["name"]), rejected


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--log-dir", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    root = root_identity(args.log_dir)
    rows, rejected = files(args.log_dir)
    if root_identity(args.log_dir) != root:
        raise SystemExit("Desktop log directory changed during baseline")
    document = {
        "schema_version": 1,
        "scope": "electron_default_app_log_directory_baseline",
        "captured_at_ns": time.time_ns(),
        "files": rows,
        "root_identity": root,
        "rejected": rejected,
        "status": "ready" if not rejected else "invalid",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(document, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    if rejected:
        raise SystemExit("unsafe pre-launch Desktop log entry")


if __name__ == "__main__":
    main()
