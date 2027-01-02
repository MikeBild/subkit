#!/usr/bin/env python3
"""Reservation and results folder for the nightly Desktop workflow (Linux side).

  ledger.py reserve  --run-dir reports/runs/<run> --release-json <json>
  ledger.py finalize --run-dir reports/runs/<run> --evidence <downloaded artifact dir> --run-url <url> ...

`reserve` recomputes the shared budget with qa/coverage/budget.py and reserves
only journeys that are not admitted yet. The stage target is a floor, so a used-up
free budget no longer stops new journeys (qa/coverage/budget.py allowance()).

`finalize` lands the run the way manual native runs land
(reports/runs/<run>/README.md, run.json, release.json, harness, results,
screenshots). It never admits: admission needs a human review of screenshots
and asserting harness lines. Goals that cannot be admitted from this run
(inconclusive, blocked, not run) are released immediately through
reservation-close.json so parallel producers are not starved.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))

import provenance
import vault_binding
import vault_browser
import vault_payments
import vault_redaction
import vault_verdicts
import vault_trace
from vault_model import execution_legs
import journeys as catalog  # noqa: E402

REVIEWS = ROOT / "qa/coverage/reviewed-end-user-journeys.v1.json"
ADMITTABLE = {"passed", "failed"}
# The asserting function of each vault case (source_proof, AGENTS.md rule 2): the verdict vault_native applies,
# never the journey's pass-through check.
VAULT_VERDICTS = {
    "sign-in": vault_verdicts.sign_in, "ask-first": vault_verdicts.ask_first,
    "ticket": vault_verdicts.passive_ticket, "redaction": vault_redaction.inspect_capture,
    "lookalike": vault_verdicts.lookalike, "no-login": vault_verdicts.no_login,
    "pay": vault_payments.approved_payment, "binding": vault_binding.approval_binding,
    "pay-expiry": vault_binding.approval_expiry, "pay-drop": vault_binding.uncertain_outcome,
    "pay-injection": vault_binding.injection_guarantee, "pay-injection-model": vault_binding.injection_model_behaviour,
    "pay-frame": vault_binding.frame_handover,
}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def admitted_ids() -> set[str]:
    data = json.loads(REVIEWS.read_text())
    return {c["id"] for c in (data.get("qa_owned_reviewed_cases") or []) + (data.get("reviewed_cases") or [])
            if isinstance(c, dict) and "id" in c}


def carried_ids() -> set[str]:
    """Admitted ids that are only carried forward from an earlier release (no fresh result yet)."""
    data = json.loads(REVIEWS.read_text())
    return {c["id"] for c in data.get("qa_owned_reviewed_cases") or []
            if isinstance(c, dict) and "id" in c and c.get("carried_forward")}


def budget() -> dict:
    out = subprocess.run([sys.executable, "qa/coverage/budget.py"], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def budget_allowance(state: dict) -> int:
    """Same rule as qa/coverage/budget.py allowance(): the stage target is a floor, not a cap."""
    sys.path.insert(0, str(ROOT / "qa/coverage"))
    import budget as budget_module  # noqa: PLC0415
    return budget_module.allowance(state)


def blocked_now(journey, pin: dict, tag: str | None) -> bool:
    """A blocked journey (Journey.blocked) or a vault case that this pin and release cannot run
    (vault_browser.precheck) would only end as a blocked receipt, so it takes no reservation from the
    admission budget."""
    if journey.blocked:
        return True
    return bool(journey.vault_plan) and vault_browser.precheck(journey.id, pin, tag) is not None


def reservable(journeys, admitted: set[str], pin: dict, tag: str | None) -> list:
    return [j for j in journeys if j.id not in admitted and not blocked_now(j, pin, tag)]


def catalog_release() -> dict:
    return json.loads(REVIEWS.read_text()).get("product") or {}


def reserve(run_dir: Path, release: dict, limit: int | None = None, only: list[str] | None = None) -> dict:
    pinned = catalog_release().get("tag")
    reviews = json.loads(REVIEWS.read_text())
    desktop_tag = ((reviews.get("surface_releases") or {}).get("desktop") or {}).get("tag")
    if pinned and release.get("tag") not in (pinned, desktop_tag):
        # Another release than the catalog's: every journey is a retest, nothing is reserved.
        run_dir.mkdir(parents=True, exist_ok=True)
        decision = {"computed_at": now(), "reserved": 0, "mode": "release_retest",
                    "release": release.get("tag"), "catalog_release": pinned}
        (run_dir / "budget-decision.json").write_text(json.dumps(decision, indent=2) + "\n")
        return decision
    admitted = admitted_ids()
    carried = carried_ids()
    pin = json.loads((ROOT / "qa/coverage/release-pin.json").read_text())
    selected = [j for j in catalog.JOURNEYS if not only or j.id in only]
    new = reservable(selected, admitted, pin, release.get("tag"))
    state = budget()
    free = budget_allowance(state)
    open_elsewhere = set(state.get("open_reservations", {}))
    candidates = [j for j in new if j.id not in open_elsewhere]
    take = candidates[:min(free, limit if limit is not None else free)]
    # Cases carried forward from an earlier release already count toward the budget (budget.py
    # counts their id once): their fresh retest never needs free budget, and a fresh admission
    # replaces the carried entry under the same id (auto_admit.py).
    retests = [j for j in selected if j.id in carried and j.id not in open_elsewhere and
               not blocked_now(j, pin, release.get("tag"))]
    take += retests
    run_dir.mkdir(parents=True, exist_ok=True)
    decision = {"computed_at": state["computed_at"], "free_budget_before": state["free_budget"],
                "new_journeys": len(new), "carried_forward_retests": len(retests), "reserved": len(take),
                "mode": "admission_candidates" if take else ("regression" if not new else "bug_hunting_only")}
    if take:
        reservation = {
            "release": {"repository": "MikeBild/subkit", "tag": release["tag"], "commit": release["product_commit"],
                        "release_id": release["release_id"]},
            "goals": {j.id: j.expected for j in take},
            "basis": f"https://github.com/MikeBild/subkit/blob/{release['product_commit']}/{catalog.GUIDE}",
            "environment": ("Hosted macos-15 arm64 runner, newest signed Desktop DMG verified by SHA256SUMS-desktop and its "
                            "signature, native Accessibility driver, disposable profiles, loopback receiver journal, "
                            "timestamped Desktop app log, profile files and pasteboard as independent readback."),
            "producer": "nightly-desktop-macos.yml",
            "reserved_at": now(),
        }
        (run_dir / "reservation.json").write_text(json.dumps(reservation, indent=2, ensure_ascii=False) + "\n")
    (run_dir / "budget-decision.json").write_text(json.dumps(decision, indent=2) + "\n")
    return decision


def load_results(evidence: Path) -> list[dict]:
    results = []
    for path in sorted(evidence.glob("nightly/*/result.json")):
        result = json.loads(path.read_text())
        if result["status"] != "skipped":  # finalize takes skipped journeys from the run summary
            results.append(result)
    return results


# Journey files committed with the run. The sign-in driver's own records (result, stage trace,
# accessibility snapshot and window of the failing stage, browser choice) show why a browser
# sign-in stopped (issue #13).
JOURNEY_FILES = ("result.json", "redaction-login-review.png", "redaction-card-review.png", "redaction-card-comparison-review.png",
                 "vault-scan.json", "vault-engine-requests.json", "fixture-journal.jsonl", "vault-chat-trail.txt", "stdio-engine.jsonl", "stdio-starts.jsonl", "receiver-journal.jsonl", "console.log",
                 "fixture-engine-requests.jsonl", "local-engine-requests.jsonl", "accessibility-dump.json",
                 "browser-signin.json", "signin-browser.json", "browser-preflight.json",
                 "normal-signin-stage-trace.json", "normal-signin-failure-ax.json", "normal-signin-failure-window.png")


def copy_journey_files(source: Path, target: Path, detailed: bool):
    for name in JOURNEY_FILES:
        if (source / name).exists():
            shutil.copy2(source / name, target / name)
    for phase in sorted(source.glob("phase-*")):
        for item in phase.iterdir():
            if item.suffix in (".jpg", ".png") and (detailed or item.name.startswith("failure-")):
                shutil.copy2(item, target / f"{phase.name}-{item.name}")
            elif item.name in ("transcript.json", "script.json") and detailed:
                shutil.copy2(item, target / f"{phase.name}-{item.name}")


def finalize(run_dir: Path, evidence: Path, meta: dict) -> dict:
    run_dir.mkdir(parents=True, exist_ok=True)
    results = load_results(evidence)
    reservation_path = run_dir / "reservation.json"
    reserved = list(json.loads(reservation_path.read_text())["goals"]) if reservation_path.exists() else []
    by_id = {r["id"]: r for r in results}
    summaries = [json.loads(p.read_text()) for p in sorted(evidence.glob("nightly/summary-*.json"))]
    not_run = [j["id"] for s in summaries for j in s["journeys"] if j["status"] == "not_run"]
    for name in ("release.json", "expectations.json", "spec-results.json", "native-preflight.json", "desktop-launch.log",
                 "desktop-startup-events.json", "desktop-startup-window.json"):
        if (evidence / name).exists():
            shutil.copy2(evidence / name, run_dir / name)
    if (evidence / "nightly/fixture-engine-requests.jsonl").exists():
        shutil.copy2(evidence / "nightly/fixture-engine-requests.jsonl", run_dir / "fixture-engine-requests.jsonl")
    for path in evidence.glob("nightly/harness-*.json"):
        shutil.copy2(path, run_dir / path.name)
    for path in evidence.glob("nightly/summary-*.json"):
        shutil.copy2(path, run_dir / path.name)
    keep_all_images = bool(reserved)
    for result in results:
        source = evidence / "nightly" / result["id"]
        target = run_dir / "journeys" / result["id"]
        target.mkdir(parents=True, exist_ok=True)
        copy_journey_files(source, target, detailed=keep_all_images or result["status"] != "passed")
    candidates, admission = desktop_documents(run_dir, results, meta)
    # Harness faults (skipped, inconclusive, blocked, or failed before the promise was reached) are
    # review_required gaps for the 06:00 night audit, never issues (AGENTS.md, Desktop self-healing).
    skipped_rows = [j for s in summaries for j in s["journeys"] if j["status"] == "skipped"]
    gaps = [{"id": r["id"], "status": r["status"], "reason": r.get("reason"), **(r.get("diagnosis") or {}),
             "folder": f"journeys/{r['id']}"} for r in results + skipped_rows
            if (r.get("diagnosis") or {}).get("fault") == "harness"]
    (run_dir / "harness-gaps.json").write_text(json.dumps({"state": "review_required" if gaps else "none",
                                                           "gaps": gaps}, indent=2, ensure_ascii=False) + "\n")
    (run_dir / "finding-candidates.json").write_text(json.dumps(candidates, indent=2, ensure_ascii=False) + "\n")
    (run_dir / "admission-input.json").write_text(json.dumps(admission, indent=2, ensure_ascii=False) + "\n")
    # Reservations are closed by qa/coverage/auto_admit.py after issue filing (or turn stale).
    release_goals = [g for g in reserved if by_id.get(g, {}).get("status") not in ADMITTABLE]
    counts = {s: sum(r["status"] == s for r in results) for s in ("passed", "failed", "inconclusive", "blocked")}
    counts["not_run"] = len(not_run)
    skipped = [j for s in summaries for j in s["journeys"] if j["status"] == "skipped"]
    counts["skipped"] = len(skipped)
    (run_dir / "release-retests.json").write_text(json.dumps(
        release_retests(results, json.loads((run_dir / "release.json").read_text()) if (run_dir / "release.json").exists() else {}),
        indent=2, ensure_ascii=False) + "\n")
    run_json = {**meta, "counts": counts, "reserved": reserved, "released_goals": release_goals,
                "journeys": [{k: r.get(k) for k in ("id", "status", "reason", "seconds")} for r in results],
                "not_run": not_run, "finalized_at": now()}
    (run_dir / "run.json").write_text(json.dumps(run_json, indent=2, ensure_ascii=False) + "\n")
    lines = [f"# Nightly signed Desktop journeys: {meta.get('release_tag', '')}", "",
             f"[Run {meta['run_id']}]({meta['run_url']}) · event `{meta.get('event')}` · QA commit `{meta.get('sha', '')[:8]}` · "
             f"macOS job {meta.get('mac_minutes', '?')} min.", "",
             "Hosted `macos-15` arm64. Newest signed Desktop DMG, verified against `SHA256SUMS-desktop` and its signature. "
             "Native Accessibility driver (`qa/desktop/nightly/driver.swift`). Each journey uses its own disposable profile.",
             "Independent readback: a loopback receiver journal (not an Engine log), the timestamped Desktop app log, "
             "profile files, the pasteboard and fresh relaunches.", "",
             "| Result | Count |", "|---|---|"] + [f"| {k} | {v} |" for k, v in counts.items()] + [
             "", "| Journey | Status | Seconds | Reason |", "|---|---|---|---|"]
    lines += [f"| [{r['id']}](journeys/{r['id']}/result.json) | {r['status']} | {r.get('seconds', '')} | "
              f"{str(r.get('reason', '')).replace('|', '/')[:160]} |" for r in results]
    lines += ["", "Failed journeys are finding candidates (`finding-candidates.json`), filed by "
              "`qa/cloud/file-candidates-step.sh` with deduplication. Reserved journeys are admitted automatically by "
              "`qa/coverage/auto-admit-step.sh` when they passed, or failed with a filed or known issue "
              "(`admission.json`); the 06:00 night audit re-grades them from raw evidence."]
    (run_dir / "README.md").write_text("\n".join(lines) + "\n")
    return run_json


PRODUCT_BLOB = "https://github.com/MikeBild/subkit/blob"


def release_retests(results: list[dict], release: dict) -> dict:
    """Compare this run with the reviewed catalog: a run on any release is a retest of the
    already admitted cases. Nothing here counts toward the stage target."""
    reviews = json.loads(REVIEWS.read_text())
    cases = {c["id"]: c for c in reviews.get("qa_owned_reviewed_cases", []) if isinstance(c, dict)}
    # After a re-pin the baseline is the previous release's verdict in retest_pending.
    pending = {item["id"]: {"release_tag": item.get("previous_release"),
                            "execution_proof": {"result": item.get("previous_result"), "issue_url": item.get("issue_url")}}
               for item in reviews.get("retest_pending") or []}
    rows = []
    for result in results:
        case = cases.get(result["id"]) or pending.get(result["id"])
        if not case:
            continue
        before = (case.get("execution_proof") or {}).get("result")
        now_status = result["status"]
        issue = (case.get("execution_proof") or {}).get("issue_url") or case.get("issue")
        if now_status not in ("passed", "failed"):
            outcome = "no_verdict"
        elif before == "passed":
            outcome = "still_passing" if now_status == "passed" else "regression_candidate"
        elif before == "failed":
            outcome = "fix_candidate" if now_status == "passed" else "still_failing"
        else:
            outcome = "no_baseline"
        rows.append({"id": result["id"], "catalog_release": case.get("release_tag"), "catalog_result": before,
                     "issue_url": issue, "release": release.get("tag"), "result": now_status, "outcome": outcome})
    return {"release": release.get("tag"), "catalog_release": (reviews.get("product") or {}).get("tag"),
            "counts_toward_target": False, "retests": rows}
QA_BLOB = "https://github.com/MikeBild/subkit/blob"


def engine_trace_ok(path, plan, result) -> bool:
    try:
        traces = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return False
    start = vault_trace.timestamp(result.get("started"))
    end = vault_trace.timestamp(result.get("finished"))
    legs = execution_legs(plan)
    if start is None or end is None or not isinstance(traces, list) or len(traces) != len(legs):
        return False
    for_review = result.get("status") == "failed" and any(
        a.get("passed") is False for a in result.get("assertions", []))
    chats = set()
    for leg, trace in zip(legs, traces):
        if not vault_trace.leg_trace_ok(trace, leg, start, end, for_review=for_review) or trace["conversation_id"] in chats:
            return False
        chats.add(trace["conversation_id"])
        start = vault_trace.timestamp(trace["finished"])
    if legs[-1].endswith("-comparison"):
        first, second = traces[-2:]
        return (vault_trace.valid_uuid(first.get("owner_id")) and first["owner_id"] == second.get("owner_id")
                and first["payment_id"] != second["payment_id"])
    return True


def desktop_documents(run_dir: Path, results: list[dict], meta: dict) -> tuple[dict, dict]:
    """finding-candidates.json (qa/cloud/file_finding_candidates.py) and admission-input.json
    (qa/coverage/auto_admit.py) for one Desktop run."""
    import inspect
    release = json.loads((run_dir / "release.json").read_text()) if (run_dir / "release.json").exists() else {}
    manifests = [json.loads(p.read_text()) for p in sorted(run_dir.glob("harness-*.json"))
                 if p.name != "harness-gaps.json"]
    harness = manifests[0] if manifests and isinstance(manifests[0], dict) else {}
    commit = release.get("product_commit")
    expectations = json.loads((run_dir / "expectations.json").read_text()) if (run_dir / "expectations.json").exists() else {}
    job_matches = not meta.get("sha") or meta["sha"] == harness.get("qa_commit")
    evidence_ok = bool(release.get("tag") and commit and job_matches and manifests and all(
        isinstance(m, dict) and m.get("qa_commit") == harness.get("qa_commit") and provenance.verified(m)
        for m in manifests))
    journeys = catalog.by_id()
    candidates, admitted = [], []
    for result in results:
        journey = journeys.get(result["id"])
        if journey is None or result["status"] == "not_run":
            continue
        folder = run_dir / "journeys" / result["id"]
        quotes = [quote for _, _, quote in journey.basis]
        found = (expectations.get("lines") or {}).get(result["id"]) or [[path, line] for path, line, _ in journey.basis]
        urls = [f"{PRODUCT_BLOB}/{commit}/{path}#L{line}" for path, line in found]
        assertions = result.get("assertions") or []
        observed = [a["name"] + (": harness gap" if a.get("status") == "harness_gap" else
                                 ": yes" if a.get("passed") else ": NO") for a in assertions]
        journey_ok = evidence_ok and result["status"] in ("passed", "failed") and (folder / "result.json").exists()
        signed_vault = (result.get("source") == "signed_release" and result.get("desktop_version") ==
                        str(release.get("tag") or "").removeprefix("v") and
                        engine_trace_ok(folder / "vault-engine-requests.json", journey.vault_plan, result))
        if journey.vault_plan:
            journey_ok = journey_ok and signed_vault
            if result["status"] == "passed":
                journey_ok = journey_ok and bool(assertions) and all(a.get("passed") is True for a in assertions)
        if result["status"] == "failed" and (not journey.vault_plan or signed_vault):
            pictures = sorted(p for p in folder.glob("*.png") if "failure" not in p.name) + \
                sorted(p for p in folder.glob("*.png") if "failure" in p.name)
            candidates.append({
                "id": result["id"], "title_draft": f"Desktop: {journey.title} fails",
                "release": release.get("tag"), "product_commit": commit,
                "goal": journey.title, "expected": quotes, "expected_urls": urls,
                "actual": [result.get("reason", "")] + [o for o in observed if o.endswith("NO")],
                "evidence_files": [p.relative_to(run_dir).as_posix() for p in pictures] +
                                  [f"journeys/{result['id']}/result.json"],
                "evidence_verified": journey_ok and bool(pictures),
                "details": {"assertions": assertions, "expected": journey.expected, "action": journey.action,
                            "diagnosis": result.get("diagnosis")},
            })
            if journey.vault_plan:
                candidate = candidates[-1]
                # Only the harness labels and decisions enter the filing queue. The scoped
                # measurements remain in the reviewed receipt referenced by evidence_files.
                candidate["details"] = {"expected": journey.expected, "action": journey.action,
                                        "assertions": [{"name": a["name"], "passed": a.get("passed") is True}
                                                       if a.get("status") != "harness_gap" else
                                                       {"name": a["name"], "status": "harness_gap"} for a in assertions]}
                candidate["evidence_files"].extend(p.relative_to(run_dir).as_posix() for name in (
                    "vault-engine-requests.json", "vault-scan.json", "fixture-journal.jsonl")
                    if (p := folder / name).is_file())
                candidate["filing"] = {"state": "review_required", "at": now(),
                    "reason": "review sanitized evidence and the post-action image before publication"
                    if pictures else "post-action screenshot unavailable; review the private diagnostic"}
            if journey.local_stdio:
                candidate = candidates[-1]
                candidate["action"] = journey.action
                candidate["attachments"] = {kind: p.relative_to(run_dir).as_posix()
                                            for kind, name in (("runtime_log", "stdio-engine.jsonl"),
                                                               ("cli_trace", "stdio-starts.jsonl"))
                                            if (p := folder / name).is_file() and p.stat().st_size}
                candidate["evidence_files"].extend(candidate["attachments"].values())
            if (result.get("diagnosis") or {}).get("fault") == "harness":
                candidates[-1]["filing"] = {
                    "state": "review_required", "at": now(),
                    "reason": "harness fault: " + str(result["diagnosis"].get("stage")) + "; the night audit fixes the "
                              "harness offline and the next nightly verifies it (no issue)"}
        assertion = VAULT_VERDICTS.get(journey.vault_plan, journey.check)
        lines, start = inspect.getsourcelines(assertion)
        proof = Path(inspect.getfile(assertion)).resolve().relative_to(ROOT).as_posix()
        doc = catalog.doc_source(journey, commit)
        admitted.append({
            "id": result["id"], "status": result["status"], "persona": journey.persona, "goal": journey.title,
            "action": journey.action, "expected": journey.expected, "evidence_ok": journey_ok,
            "outcome_readback": "; ".join(observed) or result.get("reason", ""),
            "artifact": f"journeys/{result['id']}/result.json",
            "source_proof": {"path": proof, "line": start,
                             "url": f"{QA_BLOB}/{harness.get('qa_commit')}/{proof}#L{start}-L{start + len(lines) - 1}",
                             "excerpt": "".join(lines[:12]),
                             **({"doc_url": doc["url"], "doc_line": doc["line"]} if doc else {})},
            **({"doc_source": doc} if doc else {}),
        })
    release_info = {"tag": release.get("tag"), "commit": commit, "release_id": release.get("release_id")}
    return ({"run_url": meta["run_url"], "release": release_info, "environment": "hosted_macos_release",
             "candidates": candidates},
            {"producer": "Desktop", "run_url": meta["run_url"], "release": release_info, "evidence_ok": evidence_ok,
             "surface": "Signed macOS Desktop via native Accessibility on hosted arm64",
             "fixture_scope": "Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, "
                              "loopback receiver journal, timestamped Desktop app log and profile files.",
             "journeys": admitted})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    r = sub.add_parser("reserve")
    r.add_argument("--run-dir", type=Path, required=True)
    r.add_argument("--release-json", required=True)
    r.add_argument("--limit", type=int)
    r.add_argument("--only", default="", help="Space-separated journey IDs from the nightly dispatch")
    f = sub.add_parser("finalize")
    f.add_argument("--run-dir", type=Path, required=True)
    f.add_argument("--evidence", type=Path, required=True)
    f.add_argument("--meta", required=True, help="JSON with run_id, run_url, event, sha, release_tag, mac_minutes")
    args = parser.parse_args()
    if args.command == "reserve":
        print(json.dumps(reserve(args.run_dir, json.loads(args.release_json), args.limit, args.only.split())))
    else:
        result = finalize(args.run_dir, args.evidence, json.loads(args.meta))
        print(json.dumps(result["counts"]))


if __name__ == "__main__":
    main()
