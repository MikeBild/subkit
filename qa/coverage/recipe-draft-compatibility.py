"""Measure whether shipped recipe definitions can be saved and reopened as inert drafts."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
import re
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit
from urllib.request import ProxyHandler, Request, build_opener
from uuid import uuid4


def body_digest(value):
    canonical = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return sha256(canonical.encode()).hexdigest()


def rejection_message(draft):
    message = draft.get("message") or draft.get("error") or ""
    if not isinstance(message, str):
        return ""
    return re.sub(r"(?i)(?:wf_live_|gh[pusr]_|sk-)[A-Za-z0-9_-]+", "[redacted]", message)[:1200]


def coverage_outcome(row):
    observed = row["observed"]
    if observed != "create_rejected":
        return observed
    message = row.get("error_message", "")
    recipe = row["recipe"]
    if (recipe.startswith("aws-s3/") and "s3 storage binding does not resolve" in message
            and "00000000-0000-0000-0000-000000000000" in message):
        return "prerequisite"
    if (recipe == "firebase/signin-email-password-then-firestore-read"
            and "Authorization forwarding requires verified connector authentication" in message):
        return "prerequisite"
    return "product_rejected"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--template", action="append", help="Restrict to specified catalog templates")
    parser.add_argument("--aggregate", type=Path, help="Publish separate remote coverage aggregate")
    args = parser.parse_args()
    base = os.environ["QA_BASE"].rstrip("/")
    if urlsplit(base).hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("Use the isolated local engine on the managed Cloud worker")
    key = os.environ["SUBKIT_API_KEY"]
    opener = build_opener(ProxyHandler({}))

    def request(path, body=None):
        headers = {"Authorization": "Bearer " + key, "Content-Type": "application/json"}
        req = Request(base + path, headers=headers, data=json.dumps(body).encode() if body is not None else None)
        try:
            with opener.open(req, timeout=30) as response:
                return response.status, json.load(response)
        except HTTPError as exc:
            raw = exc.read()
            try:
                return exc.code, json.loads(raw)
            except ValueError:
                return exc.code, {}

    def read(path):
        status, value = request(path)
        if status != 200:
            raise RuntimeError(f"Catalog read {path} returned HTTP {status}")
        return value

    templates = {item["slug"] for item in read("/v1/connector-templates")["items"]}
    selected = set(args.template or templates)
    if selected - templates:
        parser.error("Unknown template selection")
    executions_before = read("/v1/executions")
    if not isinstance(executions_before.get("items"), list) or executions_before["items"]:
        raise RuntimeError("Expected an engine with no pre-existing executions")
    attempt = uuid4().hex[:12]
    results = []
    args.output.parent.mkdir(parents=True, exist_ok=True)
    for template in sorted(selected):
        endpoint = "/v1/connector-templates/" + quote(template, safe="") + "/recipes"
        for recipe in read(endpoint)["recipes"]:
            slug = recipe["slug"]
            identity = f"{template}/{slug}"
            row = {"recipe": identity, "expected": "Save an inert draft and reopen the same version."}
            if not isinstance(recipe.get("workflow"), dict):
                row["observed"] = "no_workflow"
            else:
                suffix = sha256(identity.encode()).hexdigest()[:16]
                definition = {**recipe["workflow"], "slug": f"qa-{attempt}-{suffix}"}
                row["submitted_definition_sha256"] = body_digest(definition)
                status, draft = request("/v1/workflows/drafts", {"definition": definition})
                row["create_http"] = status
                if status == 201:
                    workflow = quote(draft["workflow_id"], safe="")
                    code, reopened = request(f"/v1/workflows/{workflow}/draft")
                    if args.aggregate and code not in (200, 404):
                        raise RuntimeError(f"Draft readback {identity} returned HTTP {code}")
                    saved_body = draft.get("definition")
                    reopened_body = reopened.get("definition")
                    saved_hash = body_digest(saved_body) if isinstance(saved_body, dict) else None
                    read_hash = body_digest(reopened_body) if isinstance(reopened_body, dict) else None
                    body_match = saved_hash is not None and saved_hash == read_hash
                    inert = ("current_version_id" in draft and "current_version_id" in reopened and
                             draft["current_version_id"] is None and reopened["current_version_id"] is None)
                    matches = (code == 200 and reopened.get("workflow_id") == draft["workflow_id"] and
                               draft.get("version") == reopened.get("version") == 1 and
                               bool(draft.get("version_id")) and
                               reopened.get("version_id") == draft["version_id"] and
                               bool(draft.get("digest")) and reopened.get("digest") == draft["digest"] and
                               body_match and inert)
                    row.update(
                        workflow_id=draft["workflow_id"], create_version=draft.get("version"),
                        create_version_id=draft.get("version_id"), read_version_id=reopened.get("version_id"),
                        create_digest=draft.get("digest"), read_digest=reopened.get("digest"),
                        saved_definition_sha256=saved_hash, reopened_definition_sha256=read_hash,
                        definition_readback_match=body_match, inert=inert,
                        read_http=code, observed="reopened" if matches else "readback_mismatch",
                    )
                else:
                    if args.aggregate and (status not in (400, 422) or not isinstance(draft, dict)
                                           or not draft.get("code")):
                        raise RuntimeError(f"Draft save {identity} returned unexpected HTTP {status}")
                    row["observed"] = "create_rejected"
                    if isinstance(draft, dict):
                        row["error_code"] = str(draft.get("code", ""))[:100]
                        row["error_message"] = rejection_message(draft)
            row["classification"] = coverage_outcome(row)
            results.append(row)
        summary = {"release": os.environ["QA_RELEASE_TAG"], "attempt": attempt, "template_count": len(selected),
                   "completed": template == max(selected), "scope": "catalog-to-draft compatibility",
                   "outcomes": dict(Counter(row["observed"] for row in results)), "cases": results}
        if summary["completed"]:
            after = read("/v1/executions")
            if not isinstance(after.get("items"), list) or after["items"]:
                raise RuntimeError("Unexpected execution in inert compatibility sweep")
            summary["execution_counts"] = {"before": 0, "after": 0}
        tmp = args.output.with_suffix(".partial")
        tmp.write_text(json.dumps(summary, indent=2) + "\n")
        tmp.replace(args.output)
    if args.aggregate:
        if not results or len({row["recipe"] for row in results}) != len(results):
            raise RuntimeError("Missing or duplicate recipe outcomes")
        counts = dict(Counter(row["classification"] for row in results))
        aggregate = {**{key: value for key, value in summary.items() if key != "cases"},
                     "schema_version": 1, "recipe_count": len(results), "classifications": counts,
                     "per_recipe": args.output.name,
                     "per_recipe_sha256": sha256(args.output.read_bytes()).hexdigest()}
        with args.aggregate.open("x") as stream:
            stream.write(json.dumps(aggregate, indent=2) + "\n")
        return 0
    return int(not results or any(row["observed"] != "reopened" for row in results))


if __name__ == "__main__":
    raise SystemExit(main())
