# Workspace monthly spend and parked workflow

On managed Cloud Linux with Docker Compose, Chromium, Node.js, Python, OpenSSL and curl, set `QA_PLAYWRIGHT_MODULE` to the installed Playwright module entry point and run:

```sh
bash qa/exploratory/monthly-spend/run.sh /absolute/path/to/empty-evidence
```

The release resolver checks the signed manifest for the selected release. Optional `QA_SPEND_ENGINE_BINARY` and `QA_SPEND_CLI_BINARY` select previously downloaded assets, which still must match the signed digests.

A finance-admin browser configures the actual workspace limit through **Settings → Budget**. An invited member executes normal approved workflows using the saved-workflow API. The default scenario uses a top-level model step so the run can pause before the call. A provider request step would fail at the limit. The streaming setup probe is free. The background role uses a verified loopback connection with the LiteLLM preset. The ledger must record two USD 21 gateway estimates on that same connection. The provider is a bounded loopback receiver with a synthetic OpenAI-style response and reported usage, configured at $21 per million output tokens in USD. Non-model endpoints are on a distinct loopback address so the host-based provider classifier cannot classify those requests as model calls. Every run starts with its own `run` input and its non-model steps call `/<step>/${input.run}` with their step name in the `x-qa-monthly-step` header, so the receiver counts prepare, finished and control per run. The journey registers each run tag before it submits the run, and the receiver answers 404 to tags it never issued without counting them; the scheduled endpoint-contract scan probes only static GET steps and therefore never reaches a counted route (#1530). Model calls are attributed per run through the `execution_id` of their metering rows. This uses no billing provider. It never inserts usage or mutates the database directly.

Read-only PostgreSQL checks correlate step counts, metering and audit actions. A second browser session raises the limit, and a third session reopens the persisted controls. The queued workflow is polled under the original member, with no manual retry. No calendar rollover or optional task/chat/continue pathway is inferred.

[Released AI budget contract](https://github.com/MikeBild/subkit/blob/v14.12.1/apps/engine/src/http/reference/usage-and-costs.en.md#the-ai-budget) · [Released spend-limit operations](https://github.com/MikeBild/subkit/blob/v14.12.1/apps/engine/src/api/operations/spend-limit.ts)
