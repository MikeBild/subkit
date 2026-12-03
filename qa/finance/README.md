# Released Cockpit Usage regression

Run on disposable managed Linux with Docker Compose, Node, the QA Playwright
dependencies (`npm ci --prefix qa`), and Chromium. The runner uses the signed
v12.1.6 Linux engine and the release's Postgres and object-store services. It
uses the mock model provider. It writes a synthetic workspace and eight
timestamped metering rows to its own disposable database. It also sends one
normal conversation turn and records the actual metered rows separately.
Later reruns may place that live turn outside the fixed fixture windows.

```bash
QA_FINANCE_ENGINE_TZ=Europe/Berlin bash qa/finance/run.sh /tmp/usage-berlin
QA_FINANCE_ENGINE_TZ=UTC bash qa/finance/run.sh /tmp/usage-utc
python3 qa/finance/check.py /tmp/usage-utc
```

The first command is expected to return 1 on a release exhibiting the bucketing
regression. Evidence remains in its output directory. The second is the
timezone control. Each run uses separate loopback ports, two fresh Chromium
contexts and fresh volumes. Set `QA_CHROMIUM_EXECUTABLE` to override the system
Chromium path. Credential fields are masked, and engine stdout and bootstrap
material stay in the temporary runtime. Only sanitized results, CSV and
screenshots are copied to the selected output directory.

The visible breakdown is tested in en-US and de-DE with EUR. The browser
clock is fixed. Cockpit's seven-day choice is **Last week**, using the complete
preceding calendar week in UTC. The Python standard-library CSV reader checks
the saved downloads against grouped release API readback, ungrouped totals and
the raw synthetic ledger. Source labels containing commas and quotes exercise
CSV escaping. The API price setup exists only to distinguish priced, explicitly
zero-priced and unpriced activity.
