#!/usr/bin/env python3
"""The one source of truth for the SubKit release under test: qa/coverage/release-pin.json.

  release_pin.py show               the pin as JSON
  release_pin.py env                shell exports (QA_PIN_TAG, QA_PIN_VERSION, QA_PIN_COMMIT, ...)
  release_pin.py newest             the newest signed release on GitHub (JSON)
  release_pin.py repin [--newest-json J] [--dry-run] [--full-retest]
                                    move the pin to the newest signed release when it changed

Every producer reads the pin: nightly workflows, cloud tasks (AGENTS.md), CLI and journey
scripts (qa/release-pin.sh, qa/release-pin.mjs). A re-pin is automatic and idempotent:

1. The reviewed catalog and the generated case catalog of the old release move to
   qa/coverage/releases/<old tag>/ (historical, never edited again).
2. A new reviewed catalog starts for the new release with every admitted case carried forward
   (see Carry-forward below). Only with --full-retest (explicit owner choice) is it empty: product = new release, no reviewed
   cases, and `retest_pending` lists every case of the old release (id, surface, goal, prior
   result and issue). A retest on the new release admits the case again through the normal
   path, so each case counts once per release toward the rolling stage target.
3. reports/operations/release-retest-<tag>.md lists the retest work per surface, the open
   defects to recheck and the fixed issues to verify.
4. The pin records the previous releases (the Desktop update journey starts from the last one).

Carry-forward: a re-pin to any later release (patch, minor or major: 13.0.1 -> 13.0.2, 13.1.0, 14.0.0)
does not reset QA. Every admitted case is carried forward (`carried_forward` = {from, carried_at,
retest_by, retest_required, reason}) and keeps counting toward the rolling target, shown on the Site
as "carried forward from <tag>", never as freshly passed. The product diff (GitHub compare of the
two tags) marks cases on touched surfaces or features as `retest_required`; the bulk retest
(qa/cloud/bulk_retest.py) runs those first and re-executes every other carried case within
CARRY_WINDOW_DAYS. When the diff is unavailable or truncated (GitHub lists at most 300 files),
every carried case is marked `retest_required`.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PIN = "qa/coverage/release-pin.json"
REVIEWS = "qa/coverage/reviewed-end-user-journeys.v1.json"
CASE_CATALOG = "qa/coverage/case-catalog.v1.json"
ARCHIVE = "qa/coverage/releases"
PRODUCT = "MikeBild/subkit"
SIGNED = ("SHA256SUMS", "SHA256SUMS.sig")
DESKTOP_ASSETS = ("subkit-desktop-mac-arm64.dmg", "latest-mac.yml", "SHA256SUMS-desktop", "SHA256SUMS-desktop.sig")
SEMVER = re.compile(r"^v(\d+)\.(\d+)\.(\d+)$")
SURFACE_RULES = (
    ("Desktop", re.compile(r"\bdesktop\b|macos|\.dmg\b|electron|menu bar|tray", re.I)),
    ("Web Clipper", re.compile(r"clipper|browser extension", re.I)),
    ("Cockpit", re.compile(r"cockpit", re.I)),
    ("MCP", re.compile(r"\bmcp\b", re.I)),
    ("CLI", re.compile(r"\bcli\b", re.I)),
    ("HTTP", re.compile(r"\bhttp\b|/api/|\bendpoint\b|\brest\b", re.I)),
    ("Engine", re.compile(r"\bengine\b|recipe|workflow|connector|schedul|webhook|knowledge|intake", re.I)),
)


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def primary_surface(text: str) -> str:
    return next((name for name, rule in SURFACE_RULES if rule.search(text or "")), "Unassigned")


def load(root: Path = ROOT) -> dict:
    return json.loads((root / PIN).read_text())


def env_lines(pin: dict) -> list[str]:
    release = {"release_id": pin["release_id"], "tag": pin["tag"], "product_commit": pin["commit"],
               "published_at": pin["published_at"]}
    previous = (pin.get("previous") or [{}])[-1]
    version = pin["tag"].removeprefix("v")
    if pin.get("subject") == "main":
        version = version.removesuffix(f"-main.{pin['commit'][:12]}")
    values = {"QA_PIN_TAG": pin["tag"], "QA_PIN_VERSION": version, "QA_PIN_COMMIT": pin["commit"],
              "QA_PIN_RELEASE_ID": str(pin["release_id"]), "QA_PIN_PUBLISHED_AT": pin["published_at"],
              "QA_PIN_RELEASE_JSON": json.dumps(release, separators=(",", ":")),
              "QA_PIN_ENGINE_IMAGE": pin.get("engine_image") or f"mikebild/subkit:{pin['tag'].removeprefix('v')}",
              "QA_PIN_DESKTOP": "true" if pin.get("desktop") else "false",
              "QA_PIN_PREVIOUS_TAG": previous.get("tag", ""),
              "QA_PIN_DESKTOP_TAG": (desktop_release(pin) or {}).get("tag") or ""}
    return [f"export {key}={shell_quote(value)}" for key, value in values.items()]


def shell_quote(value: str) -> str:
    return "'" + value.replace("'", "'\\''") + "'"


def api(path: str):
    headers = {"Accept": "application/vnd.github+json"}
    if os.environ.get("GH_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['GH_TOKEN']}"
    with urllib.request.urlopen(urllib.request.Request(f"https://api.github.com/repos/{PRODUCT}/{path}",
                                                       headers=headers), timeout=60) as response:
        return json.load(response)


def newest(releases: list[dict], commit_of=None) -> dict | None:
    """Highest SemVer, published, non-prerelease release that carries the signed manifest."""
    candidates = []
    for release in releases:
        match = SEMVER.match(release.get("tag_name") or "")
        names = {asset.get("name") for asset in release.get("assets") or []}
        if not match or release.get("draft") or release.get("prerelease") or not set(SIGNED) <= names:
            continue
        candidates.append((tuple(int(x) for x in match.groups()), release, names))
    if not candidates:
        return None
    _, release, names = max(candidates, key=lambda item: item[0])
    commit = commit_of(release["tag_name"]) if commit_of else release.get("target_commitish")
    return {"tag": release["tag_name"], "release_id": release["id"], "published_at": release["published_at"],
            "commit": commit, "desktop": set(DESKTOP_ASSETS) <= names, "clipper": "subkit-clipper.zip" in names}


def github_newest() -> dict | None:
    def commit_of(tag):
        obj = api(f"git/ref/tags/{tag}")["object"]
        while obj["type"] == "tag":
            obj = api(f"git/tags/{obj['sha']}")["object"]
        return obj["sha"]
    found = newest(api("releases?per_page=30"), commit_of)
    if found:
        found["engine_image"] = engine_image(found["tag"])
    return found


def engine_image(tag: str) -> str | None:
    """Digest-pinned Engine image of the release (qa/release.py), or None when the registry is unreachable."""
    try:
        sys.path.insert(0, str(ROOT / "qa"))
        import release as release_module  # noqa: PLC0415
        return release_module.engine_image(tag.removeprefix("v"))[0]
    except Exception:  # noqa: BLE001 - the image is optional metadata; scripts fall back to the tag
        return None


def retest_items(old: dict) -> list[dict]:
    items = []
    for case in old.get("qa_owned_reviewed_cases") or []:
        proof = case.get("execution_proof") or {}
        items.append({"id": case["id"], "surface": primary_surface(case.get("surface", "")),
                      "surface_detail": case.get("surface", ""), "persona": case.get("persona", ""),
                      "goal": case.get("goal", ""), "previous_release": case.get("release_tag"),
                      "previous_result": proof.get("result"),
                      "issue_url": proof.get("issue_url") or case.get("issue"),
                      "previous_run_url": proof.get("run_url"), "source_proof": (case.get("source_proof") or {}).get("url")})
    return items


def retest_markdown(new_tag: str, old_tag: str, items: list[dict], carried: list[dict] | None = None,
                    impact: dict | None = None) -> str:
    if carried is not None:
        return patch_markdown(new_tag, old_tag, items, carried, impact or {})
    by_surface = Counter(item["surface"] for item in items)
    failing = [item for item in items if item["previous_result"] == "failed"]
    lines = [f"# Release retest: {new_tag}", "",
             f"Written automatically by `qa/coverage/release_pin.py repin` when {new_tag} replaced {old_tag} as the "
             "release under test. Every case reviewed on the previous release is pending a retest on "
             f"{new_tag}; a retest admits it again through the normal path and counts once toward the rolling stage "
             "target (`python3 qa/coverage/budget.py`).", "",
             "## Order", "",
             "1. Defects that were open on the previous release (below): passed means verified fixed, comment "
             f"\"Verified fixed in {new_tag} by QA\"; failed means still open, attach the new evidence.",
             "2. Issues closed with a merged fix since the previous release: retest the linked journey; a failure is "
             "a regression (reopen, label `regression`).",
             "3. All other pending cases, surface by surface. Nightly Desktop and Web Clipper runs retest their "
             "surfaces automatically.", "",
             "## Pending retests per surface", "", "| Surface | Cases |", "| --- | --- |"]
    lines += [f"| {surface} | {count} |" for surface, count in sorted(by_surface.items())]
    lines += ["", f"## Defects open on {old_tag} ({len(failing)})", ""]
    lines += [f"- `{item['id']}` ({item['surface']}): {item['issue_url'] or 'no linked issue'}" for item in failing]
    lines += ["", "The full list with goals and previous runs is `retest_pending` in "
              "`qa/coverage/reviewed-end-user-journeys.v1.json`.", ""]
    return "\n".join(lines)


def patch_markdown(new_tag: str, old_tag: str, items: list[dict], carried: list[dict], impact: dict) -> str:
    flagged = [c for c in carried if c.get("carried_forward")]
    required = [c for c in flagged if c["carried_forward"].get("retest_required")]
    lines = [f"# Carry-forward retest: {new_tag}", "",
             f"Written automatically by `qa/coverage/release_pin.py repin` when {new_tag} replaced {old_tag}. "
             f"{new_tag} follows {old_tag}, so QA does not start from zero: "
             f"{len(flagged)} admitted cases are carried forward and keep counting toward the rolling stage target. "
             "The Site shows them as \"carried forward from <tag>\", never as freshly passed.", "",
             "## Order", "",
             f"1. Retest required ({len(required)}): carried cases whose surface or feature the product diff touched. "
             "The bulk retest (`.github/workflows/journeys.yml`) runs them first.",
             "2. Issues closed with a merged fix since the previous release: retest the linked journey first on the first "
             "release that contains the fix. Passed: comment \"Verified fixed in <tag> by QA\". Failed: reopen with the "
             "label `regression`.",
             f"3. Still pending from earlier releases ({len(items)}).",
             f"4. Every other carried case: re-executed by the rolling bulk retest within {CARRY_WINDOW_DAYS} days "
             "(`carried_forward.retest_by`).", "",
             "## Product diff", "",
             f"- Changed files: {impact.get('files', 0)}",
             f"- Surfaces touched: {', '.join(impact.get('surfaces') or []) or 'none'}",
             f"- Feature keywords: {', '.join(impact.get('keywords') or []) or 'none'}", ""]
    lines += [f"- {title}" for title in impact.get("titles") or []]
    lines += ["", f"## Retest required ({len(required)})", ""]
    lines += [f"- `{c['id']}`: {c['carried_forward'].get('reason')}" for c in required[:200]]
    lines.append("")
    return "\n".join(lines)


RELEASE_KEYS = ("tag", "commit", "release_id", "published_at")
CARRY_WINDOW_DAYS = 7
# Path segments too generic to name a feature in the product diff.
GENERIC_SEGMENTS = {"apps", "src", "test", "tests", "index", "shared", "packages", "package", "github", "workflows",
                    "release", "releasing", "readme", "docs", "json", "yml", "yaml", "integration", "scheduled",
                    "engine", "http", "chore", "main", "lock", "types", "utils", "lib", "spec", "notes",
                    "source", "keep", "races", "runner", "compose", "docker", "with", "from", "into"}


def release_line(tag: str) -> tuple[int, int] | None:
    match = SEMVER.match(tag or "")
    return (int(match.group(1)), int(match.group(2))) if match else None


def is_patch(old_tag: str, new_tag: str) -> bool:
    """True when new_tag is a later patch of old_tag's release line (13.0.1 -> 13.0.2)."""
    old, new = SEMVER.match(old_tag or ""), SEMVER.match(new_tag or "")
    return bool(old and new and old.groups()[:2] == new.groups()[:2] and int(new.group(3)) > int(old.group(3)))


def is_successor(old_tag: str, new_tag: str) -> bool:
    """True when new_tag is any later SemVer release than old_tag (patch, minor or major)."""
    old, new = SEMVER.match(old_tag or ""), SEMVER.match(new_tag or "")
    return bool(old and new and tuple(map(int, new.groups()[:3])) > tuple(map(int, old.groups()[:3])))


COMPARE_FILE_LIMIT = 300


def github_compare(old_tag: str, new_tag: str) -> dict:
    data = api(f"compare/{old_tag}...{new_tag}")
    return {"files": [f.get("filename", "") for f in data.get("files") or []],
            "titles": [(c.get("commit") or {}).get("message", "").splitlines()[0]
                       for c in data.get("commits") or [] if (c.get("commit") or {}).get("message")]}


def patch_impact(diff: dict) -> dict:
    """Surfaces and feature keywords touched by a patch diff ({files, titles})."""
    files, titles = diff.get("files") or [], diff.get("titles") or []
    if len(files) >= COMPARE_FILE_LIMIT:
        # GitHub truncates the compare file list: the impact is unknown, so every carried case is retested.
        return {"files": len(files), "titles": titles[:20], "surfaces": [], "keywords": [], "unavailable": True}
    surfaces, keywords = set(), set()
    for text in files + titles:
        surface = primary_surface(text.replace("/", " ").replace("-", " ").replace("_", " "))
        if surface != "Unassigned":
            surfaces.add(surface)
    for path in files:
        for word in re.split(r"[^a-z]+", path.lower()):
            if len(word) >= 5 and word not in GENERIC_SEGMENTS:
                keywords.add(word)
    return {"files": len(files), "titles": titles[:20], "surfaces": sorted(surfaces), "keywords": sorted(keywords)}


def impact_reason(case: dict, impact: dict) -> str | None:
    surface = primary_surface(case.get("surface") or case.get("surface_detail") or "")
    if impact.get("unavailable"):
        return "product diff unavailable"
    text = " ".join(str(case.get(k) or "") for k in ("id", "goal", "surface", "action")).lower()
    hits = [word for word in impact.get("keywords") or [] if word in text]
    if hits:
        return "feature touched: " + ", ".join(hits[:5])
    if surface in (impact.get("surfaces") or []):
        return f"surface touched: {surface}"
    return None


def carry_forward(old: dict, old_tag: str, impact: dict, keep_tag: str | None, stamp: str) -> list[dict]:
    """Admitted cases of the previous patch, marked as carried forward (never as freshly passed).
    Desktop cases admitted on the effective Desktop release (keep_tag) stay ordinary admissions."""
    carried = []
    deadline = (datetime.now(timezone.utc) + timedelta(days=CARRY_WINDOW_DAYS)).isoformat(timespec="seconds").replace("+00:00", "Z")
    for case in old.get("qa_owned_reviewed_cases") or []:
        case = json.loads(json.dumps(case))
        if keep_tag and is_desktop(case) and case.get("release_tag") == keep_tag and not case.get("carried_forward"):
            carried.append(case)
            continue
        previous = case.get("carried_forward") or {}
        reason = impact_reason(case, impact)
        case["carried_forward"] = {
            "from": previous.get("from") or case.get("release_tag") or old_tag,
            "carried_at": previous.get("carried_at") or stamp,
            # The rolling window starts when a case is first carried, so nothing stays carried forever.
            "retest_by": previous.get("retest_by") or deadline,
            "retest_required": bool(reason) or bool(previous.get("retest_required")),
            **({"reason": reason} if reason else {}),
        }
        carried.append(case)
    return carried


def desktop_release(pin: dict) -> dict | None:
    """The release the Desktop surface is tested and counted on: the pin itself when it ships a
    Desktop build, otherwise the newest earlier pin that did (pin.surfaces.desktop)."""
    if pin.get("desktop"):
        return {k: pin.get(k) for k in RELEASE_KEYS}
    carried = (pin.get("surfaces") or {}).get("desktop")
    if carried:
        return carried
    earlier = [p for p in pin.get("previous") or [] if p.get("desktop")]
    return {k: earlier[-1].get(k) for k in RELEASE_KEYS} if earlier else None


def is_desktop(case: dict) -> bool:
    return primary_surface(case.get("surface") or case.get("surface_detail") or "") == "Desktop"


def carry_desktop_to_pin(reviews: dict, pin: dict) -> int:
    """Mark Desktop cases admitted on an earlier release than the Desktop pin as carried forward.
    Returns how many were marked; already carried cases keep their window. Idempotent."""
    impact = reviews.get("patch_impact") or {}
    deadline = (datetime.now(timezone.utc) + timedelta(days=CARRY_WINDOW_DAYS)).isoformat(timespec="seconds").replace("+00:00", "Z")
    moved = 0
    for case in reviews.get("qa_owned_reviewed_cases") or []:
        if not is_desktop(case) or case.get("carried_forward") or case.get("release_tag") in (None, pin.get("tag")):
            continue
        reason = impact_reason(case, impact)
        case["carried_forward"] = {"from": case["release_tag"], "carried_at": now(), "retest_by": deadline,
                                   "retest_required": bool(reason), **({"reason": reason} if reason else {})}
        moved += 1
    return moved


def apply_surface_releases(root: Path) -> dict:
    """Make the Desktop surface count on its effective release when the pin has no Desktop build:
    record pin.surfaces.desktop and catalog.surface_releases.desktop, and carry the Desktop
    cases already admitted on that release (archived catalog) into the current catalog, so they
    count once for that release instead of waiting for a build that does not exist. Idempotent."""
    pin = load(root)
    reviews_path = root / REVIEWS
    reviews = json.loads(reviews_path.read_text())
    desktop = desktop_release(pin)
    if pin.get("desktop") or not desktop:
        changed = bool(reviews.pop("surface_releases", None)) | bool(pin.pop("surfaces", None))
        # Desktop cases admitted on an earlier Desktop release (while the pin had no Desktop build)
        # no longer count on their own release: carry them forward like any patch case, so the
        # catalog stays valid and a fresh nightly result replaces them under the same id.
        moved = carry_desktop_to_pin(reviews, pin) if pin.get("desktop") else 0
        if changed or moved:
            reviews_path.write_text(json.dumps(reviews, indent=2, ensure_ascii=False) + "\n")
            (root / PIN).write_text(json.dumps(pin, indent=2) + "\n")
        return {"desktop": desktop and desktop["tag"], "carried": 0, "carried_forward": moved}
    pin.setdefault("surfaces", {})["desktop"] = desktop
    reviews["surface_releases"] = {"desktop": {"tag": desktop["tag"], "commit": desktop["commit"],
                                               "release_id": desktop["release_id"]}}
    # Desktop cases admitted on the effective Desktop release may sit in any archived catalog:
    # the Desktop release's own, or a later non-Desktop pin's that counted them already.
    present = {c["id"] for c in reviews.get("qa_owned_reviewed_cases") or []}
    carried = []
    for archive in sorted((root / ARCHIVE).glob(f"*/{Path(REVIEWS).name}")):
        for case in json.loads(archive.read_text()).get("qa_owned_reviewed_cases") or []:
            if (is_desktop(case) and case.get("release_tag") == desktop["tag"]
                    and case.get("release_commit") == desktop["commit"] and case["id"] not in present):
                carried.append(case)
                present.add(case["id"])
    reviews["qa_owned_reviewed_cases"] = (reviews.get("qa_owned_reviewed_cases") or []) + carried
    moved = {c["id"] for c in carried}
    reviews["retest_pending"] = [item for item in reviews.get("retest_pending") or [] if item["id"] not in moved]
    reviews_path.write_text(json.dumps(reviews, indent=2, ensure_ascii=False) + "\n")
    (root / PIN).write_text(json.dumps(pin, indent=2) + "\n")
    return {"desktop": desktop["tag"], "carried": len(carried)}


def repin(root: Path, target: dict, dry_run: bool = False, compare=None, full_retest: bool = False) -> dict:
    pin = load(root)
    if target and target["tag"] == pin["tag"] and target.get("desktop") and not pin.get("desktop"):
        # The Desktop build was uploaded after the pin was made (v13.0.2: 16 minutes later). Keep
        # the pin and its catalog, but test Desktop on it from now on: an older Desktop build would
        # download this release and block every journey with its "Update ready" alert.
        summary = {"changed": True, "from": pin["tag"], "to": pin["tag"], "mode": "desktop_build_added"}
        if dry_run:
            return summary
        pin["desktop"] = True
        (root / PIN).write_text(json.dumps(pin, indent=2) + "\n")
        summary["surfaces"] = apply_surface_releases(root)
        return summary
    if not target or target["tag"] == pin["tag"]:
        return {"changed": False, "tag": pin["tag"]}
    if not SEMVER.match(target["tag"]) or not re.fullmatch(r"[0-9a-f]{40}", target.get("commit") or ""):
        raise ValueError("newest release must have a SemVer tag and a full commit SHA")
    old_tag = pin["tag"]
    reviews_path = root / REVIEWS
    old = json.loads(reviews_path.read_text())
    if (old.get("product") or {}).get("tag") != old_tag:
        raise ValueError("reviewed catalog and pin disagree; fix before re-pinning")
    # full_retest is an explicit owner choice only; every later release carries cases forward by default.
    patch = is_successor(old_tag, target["tag"]) and not full_retest
    if patch:
        # Any later release: admitted cases carry forward; only still-pending cases stay pending.
        try:
            impact = patch_impact(compare(old_tag, target["tag"]) if compare else {})
        except Exception:  # noqa: BLE001 - without the diff every carried case needs a retest
            impact = {**patch_impact({}), "unavailable": True}
        keep = (desktop_release(pin) or {}).get("tag") if not target.get("desktop") else None
        carried = carry_forward(old, old_tag, impact, keep, now())
        items = list(old.get("retest_pending") or [])
    else:
        impact, carried = None, []
        items = [{key: value for key, value in item.items()} for item in retest_items(old)]
        # Cases still pending from an older release carry over unless retested on old_tag.
        retested = {item["id"] for item in items}
        items += [item for item in old.get("retest_pending") or [] if item["id"] not in retested]
    summary = {"changed": True, "from": old_tag, "to": target["tag"], "mode": "patch" if patch else "full_retest",
               "retest_pending": len(items), "by_surface": dict(Counter(item["surface"] for item in items))}
    if patch:
        summary.update(carried_forward=sum(1 for c in carried if c.get("carried_forward")),
                       retest_required=sum(1 for c in carried if (c.get("carried_forward") or {}).get("retest_required")),
                       impact={k: impact[k] for k in ("surfaces", "keywords", "files")})
    if dry_run:
        return summary
    archive = root / ARCHIVE / old_tag
    archive.mkdir(parents=True, exist_ok=True)
    shutil.copy2(reviews_path, archive / Path(REVIEWS).name)
    if (root / CASE_CATALOG).exists():
        shutil.copy2(root / CASE_CATALOG, archive / Path(CASE_CATALOG).name)
    fresh = {key: value for key, value in old.items() if key not in ("qa_owned_reviewed_cases", "reviewed_cases", "retest_pending")}
    fresh["product"] = {"repository": PRODUCT, "release_id": target["release_id"], "tag": target["tag"],
                        "commit": target["commit"]}
    fresh["previous_releases"] = (old.get("previous_releases") or []) + [
        {"tag": old_tag, "commit": old["product"].get("commit"), "release_id": old["product"].get("release_id"),
         "archive": f"{ARCHIVE}/{old_tag}/{Path(REVIEWS).name}", "reviewed_cases": len(old.get("qa_owned_reviewed_cases") or [])}]
    fresh["reviewed_cases"] = []
    fresh["qa_owned_reviewed_cases"] = carried
    fresh["retest_pending"] = items
    if patch:
        fresh["patch_impact"] = {"from": old_tag, "to": target["tag"], **impact}
    else:
        fresh.pop("patch_impact", None)
    reviews_path.write_text(json.dumps(fresh, indent=2, ensure_ascii=False) + "\n")
    new_pin = {"schema_version": 1, "tag": target["tag"], "commit": target["commit"], "release_id": target["release_id"],
               "published_at": target["published_at"], "desktop": bool(target.get("desktop")),
               "clipper": bool(target.get("clipper")), "engine_image": target.get("engine_image"),
               "pinned_at": now(), "pinned_by": "qa/coverage/release_pin.py repin",
               "previous": (pin.get("previous") or []) + [{k: pin.get(k) for k in ("tag", "commit", "release_id", "published_at", "desktop")}]}
    if not new_pin["desktop"] and desktop_release(pin):
        new_pin["surfaces"] = {"desktop": desktop_release(pin)}
    (root / PIN).write_text(json.dumps(new_pin, indent=2) + "\n")
    summary["surfaces"] = apply_surface_releases(root)
    notes = root / "reports/operations" / f"release-retest-{target['tag']}.md"
    notes.parent.mkdir(parents=True, exist_ok=True)
    notes.write_text(retest_markdown(target["tag"], old_tag, items, carried if patch else None,
                                     fresh.get("patch_impact")))
    summary["notes"] = notes.relative_to(root).as_posix()
    return summary


def restore_patch_carry(root: Path, compare=None) -> dict:
    """Apply the release-line rule to a pin made before it existed: when the pin is a patch of the
    previous pin, carry that release's archived admissions forward (ids not admitted again yet) and
    record the patch impact. Idempotent."""
    pin = load(root)
    previous = (pin.get("previous") or [{}])[-1].get("tag")
    if not previous or not is_successor(previous, pin["tag"]):
        return {"carried": 0, "reason": "the pin is not a later release than the previous pin"}
    reviews_path = root / REVIEWS
    reviews = json.loads(reviews_path.read_text())
    archive = root / ARCHIVE / previous / Path(REVIEWS).name
    old = json.loads(archive.read_text())
    try:
        impact = patch_impact(compare(previous, pin["tag"]) if compare else {})
    except Exception:  # noqa: BLE001
        impact = {**patch_impact({}), "unavailable": True}
    present = {c["id"] for c in reviews.get("qa_owned_reviewed_cases") or []}
    keep = (desktop_release(pin) or {}).get("tag") if not pin.get("desktop") else None
    added = [c for c in carry_forward(old, previous, impact, keep, now()) if c["id"] not in present]
    reviews["qa_owned_reviewed_cases"] = (reviews.get("qa_owned_reviewed_cases") or []) + added
    moved = {c["id"] for c in added}
    reviews["retest_pending"] = [i for i in reviews.get("retest_pending") or [] if i["id"] not in moved]
    reviews["patch_impact"] = {"from": previous, "to": pin["tag"], **impact}
    reviews_path.write_text(json.dumps(reviews, indent=2, ensure_ascii=False) + "\n")
    return {"carried": len(added), "already_present": len(present & {c["id"] for c in old.get("qa_owned_reviewed_cases") or []}),
            "impact": {k: impact[k] for k in ("surfaces", "keywords", "files")}}


def carry_pending(root: Path, results: tuple[str, ...] = ("passed",)) -> dict:
    """Carry still-pending retests of earlier pins forward (owner decision 2026-11-26): a pin made
    before carry-forward existed restarted at zero. Cases whose archived result is in ``results``
    become carried admissions with retest_required set (the diff spans whole releases); the rest stay
    in retest_pending. Idempotent."""
    pin = load(root)
    reviews_path = root / REVIEWS
    reviews = json.loads(reviews_path.read_text())
    present = {c["id"] for c in reviews.get("qa_owned_reviewed_cases") or []}
    pending = {i["id"]: i for i in reviews.get("retest_pending") or [] if i["id"] not in present}
    stamp, added = now(), []
    for tag in sorted({i.get("previous_release") for i in pending.values() if i.get("previous_release")}):
        if not is_successor(tag, pin["tag"]):
            continue
        archive = root / ARCHIVE / tag / Path(REVIEWS).name
        if not archive.exists():
            continue
        old = json.loads(archive.read_text())
        wanted = {"qa_owned_reviewed_cases": [
            c for c in old.get("qa_owned_reviewed_cases") or []
            if c["id"] in pending and pending[c["id"]].get("previous_release") == tag
            and (c.get("execution_proof") or {}).get("result") in results]}
        for case in carry_forward(wanted, tag, {"unavailable": True}, None, stamp):
            case["carried_forward"]["retest_required"] = True
            case["carried_forward"]["reason"] = f"carried from {tag} across releases; retest required"
            added.append(case)
    reviews["qa_owned_reviewed_cases"] = (reviews.get("qa_owned_reviewed_cases") or []) + added
    moved = {c["id"] for c in added}
    reviews["retest_pending"] = [i for i in reviews.get("retest_pending") or [] if i["id"] not in moved]
    reviews_path.write_text(json.dumps(reviews, indent=2, ensure_ascii=False) + "\n")
    return {"carried": len(added), "still_pending": len(reviews["retest_pending"]), "results": list(results)}


def pending_for(root: Path = ROOT) -> dict[str, list[dict]]:
    """Pending retests of the pinned release grouped by surface (for producers and the Site)."""
    reviews = json.loads((root / REVIEWS).read_text())
    done = {c["id"] for c in reviews.get("qa_owned_reviewed_cases") or []}
    grouped = defaultdict(list)
    for item in reviews.get("retest_pending") or []:
        if item["id"] not in done:
            grouped[item["surface"]].append(item)
    return dict(grouped)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("show")
    sub.add_parser("env")
    sub.add_parser("newest")
    sub.add_parser("surfaces", help="apply per-surface effective releases to the current catalog")
    sub.add_parser("carry-forward", help="apply the release-line rule to the current patch pin (idempotent)")
    cp = sub.add_parser("carry-pending", help="carry pending retests of earlier pins forward (idempotent)")
    cp.add_argument("--results", default="passed", help="comma-separated archived results to carry")
    r = sub.add_parser("repin")
    r.add_argument("--newest-json")
    r.add_argument("--dry-run", action="store_true")
    r.add_argument("--full-retest", action="store_true", help="start a fresh catalog instead of carrying cases forward")
    args = parser.parse_args()
    if args.command == "show":
        print(json.dumps(load(), indent=2))
    elif args.command == "env":
        print("\n".join(env_lines(load())))
    elif args.command == "surfaces":
        print(json.dumps(apply_surface_releases(ROOT)))
    elif args.command == "carry-forward":
        print(json.dumps(restore_patch_carry(ROOT, compare=github_compare)))
    elif args.command == "carry-pending":
        print(json.dumps(carry_pending(ROOT, tuple(args.results.split(",")))))
    elif args.command == "newest":
        print(json.dumps(github_newest()))
    else:
        target = json.loads(args.newest_json) if args.newest_json else github_newest()
        print(json.dumps(repin(ROOT, target, args.dry_run, compare=github_compare, full_retest=args.full_retest)))


if __name__ == "__main__":
    main()
