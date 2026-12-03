# Task round budget and daily handoff

Run on managed Linux with Docker Compose, Node, and Chromium.

```sh
npm ci --prefix qa
bash qa/task-budget/run.sh /path/to/empty-output-directory
```

The signed v12.1.6 Engine talks to a loopback OpenAI-compatible provider through its configured endpoint. On the result script, the provider calls the Engine’s real plan tools and returns a labeled total. The no-result script emits a continuation note without preparing a result. Both scripts let the Engine account for its own turns and persist the outcome. The provider journal records tool names and scenario labels. It excludes prompts, secrets, and conversation data.

The runner creates tasks through the public HTTP API because the released form’s ordinary presets begin at ten rounds. It uses Cockpit for starting and restarting, opening result review, and granting standing permission for a daily task. The daily case leaves a manually started result unresolved before a real configured daily cron occurrence. It does not wait 24 hours for two daily ticks. The latest history and individual run state are read independently through authenticated HTTP.

The managed Cloud runner uses the same replay with a dynamically resolved signed release and the four previously reviewed goal IDs.

```sh
bun qa/runner/cli.ts run --target main --suites task-budget
```

The Schedule-history link is a separate verdict from the daily execution. If the link is still absent, the receipt retains the #550 failure and the Cloud runner exits nonzero even when the other three cases pass. The suite requires an independent zero-resource Compose teardown receipt. Set `QA_PLAYWRIGHT_MODULE` to an installed Playwright module path if needed.
