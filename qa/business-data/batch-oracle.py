"""Independent reader oracles for approved business-data workflow outputs."""
import csv
import io
import json
import sys
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_EVEN
from zoneinfo import ZoneInfo

kind = sys.argv[1]
payload = json.load(sys.stdin)
if kind == "payout":
    def amount(value):
        return format(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_EVEN), ".2f")

    matched = []
    for invoice, due in payload["invoices"].items():
        paid = sum((Decimal(row["amount"]) for row in payload["payments"]
                    if row["invoice"] == invoice), Decimal(0))
        rounded = Decimal(amount(paid))
        remaining = Decimal(due) - rounded
        matched.append({"invoice": invoice, "paid": amount(rounded), "balance": amount(remaining),
                        "decision": "review_overpayment" if remaining < 0 else
                        "leave_open" if remaining > 0 else "close"})
    print(json.dumps({"batch": payload["batch"], "allocations": matched}))
elif kind == "manifest":
    print(json.dumps(list(csv.DictReader(io.StringIO(payload, newline=""), strict=True)), ensure_ascii=False))
elif kind == "payroll":
    zone = ZoneInfo(payload["zone"])
    def clock(value, fold):
        return datetime.fromisoformat(value).replace(tzinfo=zone, fold=fold).astimezone(timezone.utc)
    def stamp(value):
        return value.isoformat(timespec="seconds").replace("+00:00", "Z")
    rows = []
    for shift in payload["shifts"]:
        start = clock(shift["start"], 0)
        end = clock(shift["end"], int(shift["fold"] == "later"))
        minutes = int((end - start).total_seconds() // 60)
        gross = (Decimal(minutes) * Decimal(payload["rate"]) / Decimal(60)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_EVEN)
        rows.append({"id": shift["id"], "start": stamp(start), "end": stamp(end), "minutes": minutes,
                     "gross": format(gross, ".2f")})
    print(json.dumps({"period": payload["period"], "shifts": rows}))
else:
    raise ValueError(kind)
