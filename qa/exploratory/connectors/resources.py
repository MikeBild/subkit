import json
import re
import sys

raw = sys.stdin.read()
if not raw:
    sys.exit(0)
sample = {"service": sys.argv[1], "scope": "container PID 1 at teardown"}
for source, target in (("VmRSS", "rss_kib"), ("VmHWM", "peak_rss_kib"), ("Threads", "threads")):
    value = re.search(rf"^{source}:\s*(\d+)", raw, re.MULTILINE)
    if value:
        sample[target] = int(value[1])
stat = next((line for line in raw.splitlines() if line.startswith("1 (")), None)
if stat:
    fields = stat.rsplit(") ", 1)[1].split()
    sample["cpu_user_ticks"] = int(fields[11])
    sample["cpu_system_ticks"] = int(fields[12])
print(json.dumps(sample))
