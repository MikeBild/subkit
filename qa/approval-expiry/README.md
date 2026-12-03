# Workflow approval expiry and resume

Run on managed Linux with Docker Compose, Node, Playwright and Chromium.

```bash
npm ci --prefix qa
bash qa/task-budget/run.sh /path/to/empty-output-directory approval-expiry
```

The signed runner provisions an isolated Engine and release Compose services.
A synthetic workflow returns a stock-count result. An authorized browser
session creates the initial short Dev approval and a longer Production
approval via supported HTTP. Chromium then uses the released Cockpit for
renewal choices. The QA script uses the real clock and reads schedules,
execution detail, and audit independently through HTTP.

The scheduled hold/recovery behavior already has coverage in
`qa/exploratory/schedule-auto-pause`. This replay focuses on the visible
upcoming notice, canceling without writes, and resuming after renewal.
The notification housekeeping sweep runs hourly, so this short replay makes
no claim about inbox or device delivery.
