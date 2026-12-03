# Released schedule failure pause

Run from a managed Linux worker with Docker, Node, Python, GitHub CLI, OpenSSL, Chromium and Playwright. The launcher verifies the v12.1.6 release and running image, provisions a synthetic tenant, and removes its project and credentials on exit.

```sh
QA_RUN_PARENT=/path/to/scratch QA_PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs \
  bash qa/exploratory/schedule-auto-pause/run.sh --with-adjacent
```

Omit `--with-adjacent` to run only the repeated-failure case. The launcher uses loopback ports 39076 and 35476 by default. Override through `SUBKIT_HOST_PORT` and `SUBKIT_DB_PORT` if needed. It writes observations to a new scratch directory. A transport interruption, timeout, or mismatched observation is recorded independently of the demonstrated scheduled-run outcome.

## Quiet-hours critical delivery probe

The same signed Linux launcher has one additional bounded entrypoint:

```sh
QA_RUN_PARENT=/path/to/scratch QA_PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs \
  bash qa/exploratory/schedule-auto-pause/run.sh --critical-notification
```

It creates only a synthetic production-mode transform workflow, waits for the released five-failure automatic-pause rule, and reads the ordinary Cockpit event stream plus `Needs you`. The fixture saves an always-held personal working-hours schedule with `critical_breakthrough: true`, then requires the real `workflow.automation_changed` frame to carry `delivery: critical_only` and to name the same attention item. It never writes the event store or fakes push payloads.

This is a signed Linux entrypoint for the server-side delivery contract, not a claim that a system notification appeared: the released Desktop decides whether to announce each critical item from that frame. A signed macOS Desktop run is required to verify native notification display and the simultaneous suppression of normal items.

On a disk-constrained worker, provide `QA_MOVE_PG_ROOT` for an extracted
PostgreSQL 17 installation and set `QA_RUN_PARENT` to private scratch storage
with room for the database and pinned RustFS fixture. The shared portable
launcher verifies both signed executables. `QA_MOVE_ENGINE_BINARY` and
`QA_MOVE_CLI_BINARY` can supply cached copies for digest verification. The
portable fixture owns one PostgreSQL cluster, one S3 service and one server-mode
Engine. The real cron and backoffs are unchanged.

A separate authenticated GET checks the saved personal preferences. The paused
workflow's SSE match must arrive at or after the independently read pause time,
so the initial schedule-create frame cannot satisfy the check. The journal
also tries to retain an ordinary failing item before the workflow is paused.
If both stream frames and both items were observed, replay the exact release
notification planner on Linux:

```sh
node qa/exploratory/schedule-auto-pause/verify-notification-policy.mjs \
  /path/to/clean/product-checkout /path/to/journey.jsonl <release-commit>
```

The comparison checks whether the normal item is eligible with open delivery,
held by the observed policy and whether the production pause is selected. It
does not measure operating-system push delivery.

The primary fixture performs only a local JavaScript business check on a synthetic order. A signed-in operator grants 12 development runs for a bounded period. The one-minute UTC cron is real. The release documents no wait after failures one and two, two minutes after failure three, six minutes after failure four, and an automatic pause after failure five. The harness keeps all public occurrence versions and terminal execution and step receipts, compares the exact execution IDs through the due minute after pause, changes the synthetic input, then resumes through `PUT /v1/schedules/{id}`. It requires a newly linked scheduler result after resume.

The optional expiry case waits until an approval genuinely expires before a due minute, reads the held receipt and execution delta, grants renewal through authenticated Cockpit, and verifies the next scheduler result. The scoped-key case uses fresh CLI processes and MCP sessions, a custom synthetic member role, approved narrow scopes, and administrator audit readback. It stores no credentials in evidence.

No fixture uses external egress, production schedules, manual timestamps, database edits, or manual workflow execution.
