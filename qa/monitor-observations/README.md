# Scheduled stock observations

Run on managed Cloud Linux with Docker Compose, Node.js, Playwright, Chromium, and the normal release resolver:

```bash
bash qa/monitor-observations/run.sh /tmp/subkit-monitor-observations
```

The destination must be empty. Allow up to seven minutes for six UTC minute boundaries and setup. The runner verifies the signed v12.1.6 release manifests and Linux engine binary, starts loopback services in a disposable Compose project, and records its teardown count.

The journey uses a workflow schedule and the public HTTP API. A signed browser session approves the exact workflow version for bounded scheduled executions in Test. No external provider is contacted. The only workflow step is a deterministic transform of synthetic schedule inputs. The regression reads execution and step output and associates each execution with its schedule occurrence. The comparator checks consecutive outputs. The API surface probe records any standalone Monitor paths in released OpenAPI.

The case inspects an empty baseline, an initial value of 17, an unchanged value of 17, one due time while paused, a controlled update to 23, a deliberate unavailable observation, and a successful observation after restoring availability. The failure acknowledgment changes the operator's inbox read state. The synthetic stock value is schedule input. The success observation makes no claim about a customer system, inventory write, or product detection of arbitrary data differences.

Release contract references:

- [Schedule history and lifecycle](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/schedules-failures-and-history.en.md)
- [Workflow Schedule API operations](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/api/operations/workflow-schedules.ts)
- [Inbox acknowledgment API operation](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/api/operations/notification-inbox.ts)
