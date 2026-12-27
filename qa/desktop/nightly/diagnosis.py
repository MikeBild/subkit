"""Failure diagnosis for nightly Desktop journeys: which stage failed, which artifacts show it,
and whether the fault is the product or the harness (pure functions, unit tested).

product  The released app broke a product promise that the journey reached: a finding candidate
         filed through the normal dedup path (qa/cloud/file_finding_candidates.py).
harness  The journey did not reach the promise (navigation, fixture, precondition, timeout, skip):
         a `review_required` gap without an issue. The 06:00 night audit analyses it from the
         artifacts, pushes a harness fix and the next nightly verifies it (AGENTS.md).
"""
from __future__ import annotations

from pathlib import Path

# Journeys whose readback mixes preconditions with the product promise. Only a failure of the
# listed promise assertions, with every precondition met, is a product fault.
PRODUCT_ASSERTIONS = {
    "desktop-update-keeps-server-sign-in": (
        "after the update the same profile is kept and active",
        "the updated app's menu bar does not say Not signed in",
        "the updated app made an authenticated Engine request",
    ),
}
ARTIFACT_SUFFIXES = (".png", ".jpg", ".json", ".jsonl", ".log", ".txt")


def failed_stage(result: dict, transcripts: list[dict], names: list[str] | None = None) -> str:
    for index, transcript in enumerate(transcripts):
        if transcript.get("status") not in (None, "completed"):
            step = transcript.get("failed_step") or {}
            label = f" {step['label']}" if step.get("label") else ""
            leg = names[index] if names and index < len(names) else f"phase {index}"
            return f"{leg} step {step.get('index')} ({step.get('op')}{label}): {transcript.get('status')}"
    failed = [a["name"] for a in result.get("assertions") or [] if a.get("passed") is False]
    if failed:
        return "readback: " + "; ".join(failed)
    return result.get("reason") or result.get("status") or "unknown"


def fault(result: dict, transcripts: list[dict]) -> str:
    status = result.get("status")
    if status == "passed":
        return "none"
    if status != "failed":
        return "harness"  # skipped, blocked, inconclusive, not_run: the promise was never reached
    promise = PRODUCT_ASSERTIONS.get(result.get("id"))
    if promise is None:
        return "product"  # the driver or readback asserted the journey's own promise
    if any(t.get("status") == "assertion_failed" for t in transcripts):
        return "harness"  # an in-flow precondition (update offered, sign-in page) was not met
    assertions = result.get("assertions") or []
    preconditions = [a for a in assertions if not a["name"].startswith(promise)]
    promised = [a for a in assertions if a["name"].startswith(promise)]
    preconditions_met = preconditions and all(a.get("passed") is True for a in preconditions)
    if preconditions_met and any(a.get("passed") is False for a in promised):
        return "product"
    return "harness"


def artifacts(folder: Path) -> list[str]:
    if not folder.is_dir():
        return []
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*")
                  if p.is_file() and p.suffix in ARTIFACT_SUFFIXES and p.name != "script.json")


def diagnose(result: dict, transcripts: list[dict], folder: Path | None = None,
             names: list[str] | None = None) -> dict:
    """`names` labels each transcript ("phase 0", "phase 0 continued", ...) when they are not one per phase."""
    kind = fault(result, transcripts)
    diagnosis = {"fault": kind, "stage": failed_stage(result, transcripts, names)}
    if kind != "none":
        diagnosis["filing"] = "candidate" if kind == "product" else "review_required"
        if folder is not None:
            diagnosis["artifacts"] = artifacts(folder)
    return diagnosis


CONFIRM = "/v1/identity/desktop-login/confirm"
LOGIN_START = "/v1/identity/login/start"
CALLBACK = "/v1/identity/login/callback"


def session_lost_after_callback(requests: list[dict]) -> bool:
    """The fixture Engine finished the IdP callback, yet the next Desktop confirmation request was
    sent back to the login chooser and the consent form was never served: the browser did not
    send the session cookie the callback set."""
    paths = [(r.get("path"), r.get("status")) for r in requests]
    callbacks = [i for i, (path, status) in enumerate(paths) if path == CALLBACK and status == 302]
    if not callbacks:
        return False
    after = paths[callbacks[0] + 1:]
    if (CONFIRM, 200) in after:
        return False
    return any(path == CONFIRM and status == 302 and any(p == LOGIN_START for p, _ in after[i + 1:])
               for i, (path, status) in enumerate(after))


def signin_reason(signin: dict, requests: list[dict]) -> str:
    """Journey reason for a browser sign-in that did not reach the Desktop profile. The native
    driver records its failed stage as `step`; harness wrappers record a `reason`."""
    detail = signin.get("reason") or signin.get("step") or "no result"
    if session_lost_after_callback(requests):
        detail += f" (session cookie not kept by browser {signin.get('browserBundle', 'unknown')}: " \
                  "desktop-login/confirm went back to the login chooser after the IdP callback)"
    return f"browser sign-in: {detail}"
