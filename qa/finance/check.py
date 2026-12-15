"""Reconcile independent CSV downloads against API and disposable ledger rows."""
import csv
import json
import re
from collections import Counter
from datetime import datetime
import sys
from decimal import Decimal
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else "evidence")
raw = json.loads((root / "usage.json").read_text())
# v14 added connection and region. Archived pre-v14 receipts keep their original schema.
release = json.loads((root / "release.json").read_text())["tag"]
legacy = re.fullmatch(r"v(\d+)\.\d+\.\d+", release)
dimensions = () if legacy and int(legacy[1]) < 14 else ("connection", "region")
checks = []
failures = []
def check(case, field, actual, expected):
    if actual != expected:
        failures.append({"case": case, "field": field, "actual": actual, "expected": expected})
def count_label(text, labels):
    for label in labels:
        match = re.search(re.escape(label) + r"\s+([0-9][0-9.,\u00a0\u202f ]*)", text)
        if match:
            return int(re.sub(r"\D", "", match[1]))
    return None
def amount(value):
    return None if value in (None, "") else str(Decimal(str(value)).normalize())
for row in raw["windows"]:
    case = row["locale"] + "/" + row["window"]
    q = row["export_query"]["query"]
    begin, end = map(datetime.fromisoformat, (q["from"], q["to"]))
    exact_expected = {
        "24h": ("2026-11-22T23:30:00.000Z", "2026-11-23T23:30:00.000Z"),
        "lastWeek": ("2026-11-16T00:00:00.000Z", "2026-11-23T00:00:00.000Z"),
    }[row["window"]]
    check(case, "window bounds", (q["from"], q["to"]), exact_expected)
    ledger = [r for r in raw["stored"] if begin <= datetime.fromisoformat(r["created_at"]) < end]
    counts = tuple(sum(r[key] for r in ledger) for key in ("prompt_tokens", "completion_tokens"))
    api = row["aggregate"]
    totals = api["totals"]
    check(case, "API calls vs ledger", totals["calls"]["total"], len(ledger))
    check(case, "API input/output vs ledger", tuple(totals["tokens"][k] for k in ("prompt", "completion")), counts)
    file = root / row["evidence_file"]
    with file.open(encoding="utf-8-sig", newline="") as stream:
        header, *body = list(csv.reader(stream, strict=True))
    width = 10 + len(dimensions)
    if len(header) != width or not body or any(len(cells) != width for cells in body):
        raise ValueError(f"{case} expected nonempty {width}-column CSV for {release}")
    if dimensions:
        label = {"de-DE": "KI-Verbindungs-ID", "en-US": "AI connection ID"}[row["locale"]]
        check(case, "CSV dimension headers", header[10:], [label, "Region"])
        check(case, "export grouping", q["group_by"], "flow,model,connection,region")
    actual = Counter((r[0], r[2], int(r[3]), int(r[4]), int(r[5]), int(r[6]), int(r[7]),
                      amount(r[8]), r[9], *r[10:]) for r in body)
    expected = Counter()
    for group in row["grouped"]["groups"]:
        for bucket in group["buckets"]:
            value = bucket.get("cost") or {}
            price = value.get("amount")
            if price == 0 and value.get("unpriced_calls", 0):
                price = None
            expected[(bucket["ts"][:13 if q["bucket"] == "hour" else 10], group["key"]["model"],
                      bucket["calls"], *[bucket["tokens"].get(t, 0) for t in ("prompt", "completion", "cache_read", "cache_creation")],
                      amount(price), "" if price is None else row["grouped"]["cost"]["currency"],
                      *(group["key"].get(axis) or "" for axis in dimensions))] += 1
    check(case, "CSV vs grouped API buckets", list(actual.items()) if actual != expected else "match",
          list(expected.items()) if actual != expected else "match")
    csv_totals = tuple(sum(int(r[i]) for r in body) for i in (3, 4, 5))
    check(case, "CSV calls/input/output vs ledger", csv_totals, (len(ledger), *counts))
    ui = row["ui"]
    ui_tokens = (count_label(ui["technical"], ("Input tokens", "Eingabe-Token")),
                 count_label(ui["technical"], ("Output tokens", "Ausgabe-Token")))
    check(case, "UI input/output vs ledger", ui_tokens, counts)
    ui_calls = next((int(line) for line in ui["calls"].splitlines() if line.isdecimal()), None)
    check(case, "UI calls vs ledger", ui_calls, len(ledger))
    check(case, "CSV priced subtotal vs API", amount(sum(Decimal(r[8]) for r in body if r[8])),
          amount(api["cost"]["amount"]))
    rendered = re.search(r"€\s*(\d+\.\d{2})|(\d+,\d{2})\s*€", ui["cost"])
    check(case, "UI rounded EUR cost", str(Decimal((rendered[1] or rendered[2]).replace(",", "."))) if rendered else None,
          str(Decimal(str(api["cost"]["amount"])).quantize(Decimal("0.01"))))
    unpriced = re.search(r"(?:Calls without a price|Aufrufe ohne Preis):\s*(\d+)", ui["cost"])
    check(case, "UI unpriced count vs API", int(unpriced[1]) if unpriced else None, api["cost"]["unpriced_calls"])
    width = 13 if q["bucket"] == "hour" else 10
    expected_buckets = Counter((datetime.fromisoformat(r["created_at"]).isoformat()[:width], r["model"]) for r in ledger)
    actual_buckets = Counter()
    for cells in body:
        if int(cells[3]):
            actual_buckets[(cells[0], cells[2])] += int(cells[3])
    check(case, "UTC bucket placement vs ledger", sorted(actual_buckets.items()), sorted(expected_buckets.items()))
    check(case, "quoted model literal round-trip", any(r[2] == 'qa, "quoted" model' for r in body), True)
    check(case, "unpriced clears cost and currency", {(r[8], r[9]) for r in body if r[2] == 'qa, "quoted" model'} == {("", "")}, True)
    zero_rows = [r for r in body if r[2] == "qa-zero" and int(r[3])]
    check(case, "zero price retains numeric zero and currency", bool(zero_rows) and all(r[8] == "0" and r[9] == "EUR" for r in zero_rows), True)
    checks.append({"case": case, "bounds": [q["from"], q["to"]], "csv_rows": len(body),
                   "calls": len(ledger), "input_tokens": counts[0], "output_tokens": counts[1],
                   "api_cost": api["cost"], "ui_cost": ui["cost"], "header": header})
report = {"windows": checks, "disagreements": failures}
(root / "comparison.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
print(json.dumps({"windows":len(checks),"disagreements":[{k:r[k] for k in ("case","field")} for r in failures]}, ensure_ascii=False))
raise SystemExit(1 if failures else 0)
