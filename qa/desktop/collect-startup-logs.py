#!/usr/bin/env python3
"""Collect redacted post-launch deltas from Electron's documented macOS log path."""
import argparse
import hashlib
import json
import os
import stat as stat_module
import re
import subprocess
import sys
from pathlib import Path

from startup_log_identity import boundary_digest, root_identity

MAX_LOG_BYTES = 12 * 1024 * 1024
LOG_NAME = re.compile(r"subkit\.log(?:\.[1-4])?$")
ROOT = Path(__file__).resolve().parents[2]
REDACTOR = ROOT / "qa/evidence.py"


def current_files(log_dir: Path):
    if not log_dir.is_dir():
        return [], []
    rows, rejected = [], []
    for path in log_dir.iterdir():
        if not LOG_NAME.fullmatch(path.name):
            continue
        if path.is_symlink() or not path.is_file():
            rejected.append({"name": path.name, "reason": "not_regular_file"})
            continue
        stat = path.stat()
        rows.append((path, {
            "name": path.name, "device": stat.st_dev, "inode": stat.st_ino,
            "size": stat.st_size, "mtime_ns": stat.st_mtime_ns,
        }))
    return sorted(rows, key=lambda item: item[1]["name"]), rejected


def load_baseline(path: Path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise SystemExit("invalid pre-launch log baseline") from error
    if not (
        isinstance(value, dict)
        and value.get("scope") == "electron_default_app_log_directory_baseline"
        and value.get("status") == "ready"
        and isinstance(value.get("captured_at_ns"), int)
        and isinstance(value.get("files"), list)
        and "root_identity" in value
        and value.get("rejected") == []
    ):
        raise SystemExit("untrusted pre-launch log baseline")
    return value


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--log-dir", type=Path, required=True)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--events", type=Path, required=True)
    parser.add_argument("--source-output", type=Path, required=True)
    parser.add_argument("--pid", type=int, required=True)
    parser.add_argument("--exclusive-main-pid", type=int, required=True)
    args = parser.parse_args()
    if args.pid <= 0 or args.pid != args.exclusive_main_pid:
        raise SystemExit("current Desktop PID is not exclusively bound")

    baseline = load_baseline(args.baseline)
    try:
        root = root_identity(args.log_dir)
    except ValueError as error:
        raise SystemExit(str(error)) from error
    if baseline["root_identity"] is not None and baseline["root_identity"] != root:
        raise SystemExit("Desktop log directory was replaced after baseline")

    prior = {
        (item.get("device"), item.get("inode")): item
        for item in baseline["files"]
        if isinstance(item, dict)
        and all(isinstance(item.get(key), int) for key in ("device", "inode", "size"))
    }
    files, rejected = current_files(args.log_dir)
    chunks, selected = [], []
    remaining = MAX_LOG_BYTES
    for path, metadata in files:
        identity = metadata["device"], metadata["inode"]
        before = prior.get(identity)
        offset = 0
        if before:
            if metadata["size"] < before["size"]:
                rejected.append({"name": metadata["name"], "reason": "tracked_file_shrank"})
                continue
            offset = before["size"]
        elif metadata["mtime_ns"] < baseline["captured_at_ns"]:
            rejected.append({"name": metadata["name"], "reason": "untracked_prelaunch_file"})
            continue
        try:
            with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as handle:
                info = os.fstat(handle.fileno())
                if (info.st_dev, info.st_ino) != identity or not stat_module.S_ISREG(info.st_mode):
                    raise ValueError("file_identity_changed")
                if before and boundary_digest(handle, offset) != before.get("boundary_sha256"):
                    raise ValueError("tracked_prefix_changed")
                payload_size = metadata["size"] - offset
                if payload_size > remaining:
                    raise ValueError("oversize_delta")
                handle.seek(offset)
                payload = handle.read(payload_size)
                if len(payload) != payload_size:
                    raise ValueError("file_changed_during_read")
        except (OSError, ValueError) as error:
            reason = str(error) if isinstance(error, ValueError) else "file_open_failed"
            rejected.append({"name": metadata["name"], "reason": reason})
            continue
        if not payload:
            continue
        remaining -= len(payload)
        selected.append({
            "name": metadata["name"], "bytes": len(payload),
            "offset": offset, "sha256": hashlib.sha256(payload).hexdigest(),
        })
        chunks.append(payload.decode("utf-8", errors="replace"))

    if root_identity(args.log_dir) != root:
        raise SystemExit("Desktop log directory changed during collection")
    total = sum(item["bytes"] for item in selected)
    source = {
        "schema_version": 2,
        "scope": "electron_default_log_delta",
        "launch_pid": args.pid,
        "exclusive_main_pid": args.exclusive_main_pid,
        "baseline_status": baseline["status"],
        "candidate_count": len(files),
        "selected_count": len(selected),
        "total_bytes": total,
        "rejected": rejected,
        "files": selected,
        "status": "ready",
    }
    if total > MAX_LOG_BYTES:
        source["status"] = "rejected_oversize"
        chunks = []
    result = subprocess.run(
        [sys.executable, str(REDACTOR), "desktop"],
        input="".join(chunks),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if result.returncode:
        source["status"] = "redaction_failed"
        source["redactor_exit"] = result.returncode
    args.events.parent.mkdir(parents=True, exist_ok=True)
    args.events.write_text(result.stdout if result.returncode == 0 else "", encoding="utf-8")
    args.source_output.parent.mkdir(parents=True, exist_ok=True)
    args.source_output.write_text(json.dumps(source, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    if result.returncode or source["status"] != "ready":
        raise SystemExit("Desktop log delta collection failed")


if __name__ == "__main__":
    main()
