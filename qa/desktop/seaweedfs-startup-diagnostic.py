"""Classify private SeaweedFS logs without copying any log text or credentials."""
import json
from pathlib import Path
import re
import sys

PATTERNS = {
    "unsupported_flag": r"flag provided but not defined|unknown (?:flag|option)",
    "port_in_use": r"address already in use",
    "unix_socket_path": (r"unix.*(?:name too long|invalid argument)|sun_path|socket path.{0,30}too long"
                         r"|unix socket path limit|socket path.{0,300}does not fit"),
    "bind_denied": r"(?:listen|bind).{0,100}(?:permission denied|operation not permitted|can't assign requested address)",
    "permission_denied": r"permission denied|operation not permitted",
    "invalid_configuration": r"(?:config|identity|json).{0,100}(?:invalid|parse|failed|error)",
    "unsupported_executable": r"bad cpu type|exec format error|cannot execute binary",
    "panic": r"(?:^|\n)panic:",
}


def classify(text):
    return [name for name, pattern in PATTERNS.items() if re.search(pattern, text, re.I)]


def identity(evidence):
    try:
        metadata = json.loads((evidence / "seaweedfs-provenance.json").read_text())
    except (OSError, ValueError):
        return {}
    if not isinstance(metadata, dict):
        return {}
    result = {}
    for key, pattern in (
        ("version", r"\d+\.\d+(?:\.\d+)?"),
        ("platform", r"(?:darwin-arm64|linux-amd64)"),
        ("binary_sha256", r"[0-9a-f]{64}"),
        ("archive_sha256", r"[0-9a-f]{64}"),
    ):
        value = metadata.get(key)
        if isinstance(value, str) and re.fullmatch(pattern, value):
            result[key] = value
    return result


def main():
    log, evidence, exit_code, phase = sys.argv[1:]
    evidence = Path(evidence)
    try:
        with Path(log).open("rb") as raw:
            raw.seek(max(0, raw.seek(0, 2) - 65536))
            text = raw.read().decode(errors="replace")
    except OSError:
        text = ""
    categories = classify(text)
    receipt = {
        "phase": phase if phase in {"listener", "bucket"} else "unknown",
        "child_exit": int(exit_code),
        "classification": categories or ["unclassified"],
        "startup_log_nonempty": bool(text),
        "verified_binary": identity(evidence),
    }
    (evidence / "seaweedfs-startup-failure.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print("SeaweedFS startup diagnostic: " + ", ".join(receipt["classification"]), file=sys.stderr)


if __name__ == "__main__":
    main()
