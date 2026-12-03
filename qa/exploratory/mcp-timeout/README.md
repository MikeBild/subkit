# External MCP caller timeout

On managed Linux with Docker Compose, Chromium, and the QA Playwright dependencies installed:

```sh
QA_RELEASE_TAG=v12.1.6 bash qa/task-budget/run.sh /tmp/subkit-mcp-timeout-report mcp-timeout
```

The launcher verifies the signed release and starts a disposable Engine and database. The journey uses the documented tenant setting and approves a single saved read-only workflow for three live executions through the Engine HTTP API using a signed-in operator session. It reads each execution back through HTTP and opens its technical step detail in Cockpit.

The loopback Streamable HTTP tool returns a fixed stock count of seven. The receiver records its own request IDs, start and completion timestamps, and any observed transport closure or cancellation notification. The fixture deliberately finishes its harmless read independently to distinguish the caller's deadline from remote work stopping. One fast call and one slow call use the initial setting. The same slow call and unchanged workflow run again after the operator raises the setting. A held run or a run without receiver evidence cannot pass.
