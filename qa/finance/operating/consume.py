"""Independently reconcile the downloaded UTF-8 usage CSV in decimal units."""
import csv
from collections import defaultdict
from decimal import Decimal
import json
import sys

with open(sys.argv[1], encoding="utf-8-sig", newline="") as file:
    reader = csv.DictReader(file, strict=True)
    assert reader.fieldnames == [
        "Hour", "Origin", "Model", "AI calls", "Input tokens", "Output tokens",
        "Cache read", "Cache written", "Cost", "Currency",
    ], reader.fieldnames
    rows = list(reader)
active = [row for row in rows if int(row["AI calls"])]
models = defaultdict(lambda: {"calls": 0, "input": 0, "output": 0, "cache_read": 0,
                             "cache_written": 0, "cost": Decimal(0), "currency": set()})
for row in active:
    totals = models[row["Model"]]
    for key, column in (("calls", "AI calls"), ("input", "Input tokens"), ("output", "Output tokens"),
                        ("cache_read", "Cache read"), ("cache_written", "Cache written")):
        totals[key] += int(row[column])
    totals["cost"] += Decimal(row["Cost"]) if row["Cost"] else Decimal(0)
    totals["currency"].add(row["Currency"])
for totals in models.values():
    totals["cost"] = str(totals["cost"])
    totals["currency"] = sorted(totals["currency"])
print(json.dumps({"rows": len(rows), "active_rows": active, "by_model": models}, indent=2))
