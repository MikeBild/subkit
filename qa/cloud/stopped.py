"""Name the step and the error that stopped a journey suite before its verdict."""
import json
import re

SECRETS = (
    (re.compile(r"wf_live_[\w-]+"), "[redacted]"),
    (re.compile(r"(?i)(bearer\s+)\S+"), r"\1[redacted]"),
    (re.compile(r"://[^\s/@]+@"), "://[redacted]@"),
    (re.compile(r"\b[0-9a-fA-F]{32,}\b"), "[redacted]"),
)
STEP_FIELDS = ("stopped_at", "stoppedAt", "stage", "location")
ERROR_FIELDS = ("error", "message", "summary", "failure", "blocker", "diagnostic", "interruption",
                "reason", "fixtureError", "directControlBlocker")
CASE_FIELDS = ("id", "goal", "label", "name")
UNDECIDED = ("blocked", "inconclusive", "unverified", "needs_review")


def clean(value, limit=600):
    for pattern, replacement in SECRETS:
        value = pattern.sub(replacement, value)
    return value.strip()[:limit]


def field(record, names):
    """First recorded text, looking into nested records such as `diagnostic.summary`."""
    for name in names:
        value = record.get(name)
        if isinstance(value, dict):
            value = field(value, names)
        elif isinstance(value, list):
            value = "; ".join(item for item in value if isinstance(item, str))
        if isinstance(value, str) and value.strip():
            return clean(value)
    return None


def step_of(record):
    """A step beside the error, or inside the record that carries the error."""
    return field(record, STEP_FIELDS) or next(
        (found for name in ERROR_FIELDS if isinstance(record.get(name), dict)
         if (found := field(record[name], STEP_FIELDS))), None)


def position(report):
    """Where the suite stood, for a harness that records only its error."""
    for name in ("goals", "cases", "observations"):
        rows = report.get(name)
        if isinstance(rows, dict) and rows:
            return f"after {clean(str(list(rows)[-1]), 120)}"
        if isinstance(rows, list) and rows and isinstance(rows[-1], dict):
            last = field(rows[-1], CASE_FIELDS)
            if last:
                return f"after {last}"
    return "before the first case"


def read(path):
    try:
        value = json.loads(path.read_text())
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def stopped_row(report):
    """The last row of a report, when it stopped without a verdict and recorded its own error."""
    for name in ("cases", "goals", "observations"):
        rows = report.get(name)
        last = rows[-1] if isinstance(rows, list) and rows else None
        if not isinstance(last, dict) or not isinstance(last.get("status"), str):
            continue
        if last["status"] not in UNDECIDED:
            continue
        label, error = field(last, CASE_FIELDS), field(last, ERROR_FIELDS)
        if label and error:
            return {"stopped_at": step_of(last) or label, "error": error}
    return None


def stop_of(folder, report=None):
    """The stop of a whole suite: its report, an uncaught error, its last row, then the launcher."""
    report = report if isinstance(report, dict) else {}
    error = field(report, ERROR_FIELDS)
    if error:
        return {"stopped_at": step_of(report) or position(report), "error": error}
    crash = read(folder / "journey-stop.json")
    if field(crash, ERROR_FIELDS):
        return {"stopped_at": step_of(crash) or "journey", "error": field(crash, ERROR_FIELDS)}
    row = stopped_row(report)
    if row:
        return row
    launcher = read(folder / "launcher.json")
    try:
        lines = (folder / "launcher-stderr.txt").read_text(errors="replace").splitlines()
    except OSError:
        lines = []
    last = next((clean(line) for line in reversed(lines) if line.strip()), None)
    if report and not last:
        return {"stopped_at": position(report), "error": "The journey ended without reaching this case"}
    return {"stopped_at": field(launcher, ("last_stage",)) or "launcher",
            "error": last or "The launcher ended without an error message"}


def describe(row, label, stop):
    """One line for an undecided case: its own error, or else the stop of the suite."""
    own = row
    for name in ("observation", "outcome"):
        if isinstance(own.get(name), dict):
            own = {**own, **own[name]}
    error = field(own, ERROR_FIELDS)
    if row == stop or not error:
        step, error = stop["stopped_at"], stop["error"]
    else:
        step = step_of(own) or label
    step = step.removeprefix("at ")
    place = step if step.startswith(("before ", "after ")) else f"at {step}"
    return f"Stopped {place}: {error}"
