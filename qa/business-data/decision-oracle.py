"""Independent ledger and civil-time calculations for synthetic reader receipts."""
import datetime as dt
import decimal
import json
import sys
from zoneinfo import ZoneInfo


def reconciliation(data):
    d = decimal.Decimal
    cent = d("0.01")
    values = [d(line).quantize(cent, rounding=decimal.ROUND_HALF_EVEN) for line in data["entries"]]
    total = sum(values, d(0))
    statement = d(data["statement"])
    variance = total - statement
    return {"batch": data["batch"], "posted": [f"{v:.2f}" for v in values],
            "total": f"{total:.2f}", "statement": f"{statement:.2f}", "variance": f"{variance:.2f}",
            "decision": "release" if variance == 0 else "investigate"}


def appointment(data):
    source = ZoneInfo(data["zone"])
    recipient = ZoneInfo(data["recipientZone"])
    wall = dt.datetime.fromisoformat(data["wall"])
    utc = dt.timezone.utc
    candidates = {wall.replace(tzinfo=source, fold=fold).astimezone(utc) for fold in (0, 1)}
    valid = sorted(t for t in candidates if t.astimezone(source).replace(tzinfo=None) == wall)
    assert (len(valid) == 2) if data["kind"] == "fold" else (not valid and len(candidates) == 2)
    chosen = (max if data["choice"] == "later" else min)(valid or candidates)
    local = chosen.astimezone(source)
    return {"reference": data["reference"], "requested": data["wall"], "choice": data["choice"],
            "confirmed": local.isoformat(timespec="minutes"),
            "instant": chosen.isoformat(timespec="seconds").replace("+00:00", "Z"),
            "recipient": chosen.astimezone(recipient).isoformat(timespec="minutes")}


def main():
    data = json.load(sys.stdin)
    result = reconciliation(data) if "entries" in data else appointment(data)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
