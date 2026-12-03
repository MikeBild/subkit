# Workspace usage investigation

Run on managed Linux with Docker Compose, Node, Playwright, and Chromium.

```bash
npm ci --prefix qa
bash qa/task-budget/run.sh /path/to/empty-output-directory usage-investigation
```

This replay uses an isolated signed Engine, synthetic users and a metered
loopback OpenAI-compatible endpoint. Two real chat conversations provide
cached and explicit-zero controls. A released workflow request step calls
the same provider without a cache metric. A separate chat receives a
controlled 401. No external account is used. PostgreSQL is queried in a
read-only transaction solely for durable usage attribution, call IDs and
reasons. Public usage HTTP and Cockpit provide independent aggregates.

The cache disclosure assertion follows the released usage guide. On
v12.1.6, a provider response with positive input tokens and no cache
metric produced a Workflow steps row of 0% instead of No data. The
suite preserves that failed assertion separately from the contributor and
failure drill-down passes.
