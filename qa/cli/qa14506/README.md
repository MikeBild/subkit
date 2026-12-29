# QA-14506 cli journeys

Launcher suite `launcher-qa14506-cli` (`qa/journeys/catalog.json`):

- `execution-idempotent-replay-crosses-cli-and-http`
- `execution-stats-groups-start-channels-without-double-counting`
- `http-execution-stats-isolate-known-runs-by-window`
- `http-execution-stats-local-calendar-date-crosses-utc-midnight`

```sh
bun qa/runner/cli.ts run --target main --only execution-idempotent-replay-crosses-cli-and-http
```

`local.sh` is the QA-14501 launcher shell: it starts a server-mode Engine from the release pin through
`qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject (`qa_launcher_prepare_cli`, version and
digest checked). Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt
and exits 77.

`journey.mjs` bootstraps the workspace. The owner (an administrator, the workflow operator and synthetic writer)
acts over HTTP and through the signed CLI with a key of their own; the CLI talks to a loopback proxy that
forwards to the Engine and claims every CLI request in `attempt.json`. A separately invited administrator is the
independent reader, over HTTP and through the signed CLI with their own key. Setup (bootstrap, keys, the
invitation) happens before `started`, so the Engine-log check (`qa/mcp/qa5/verify.py`) covers the judged cases
only. One-time key values, invitation tokens and session cookies are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`). Every case
uses a workflow of its own, approved through the owner's Cockpit session, and every statistics request is
narrowed to that workflow (`workflow_id`), so the cases never count each other's runs.

1. **Idempotent replay.** The owner starts a run with `POST /v1/executions`, `"async":true` and an
   `Idempotency-Key` header (`http-api.en.md`, "Start a long run in the background": `202`). The approval allows
   two runs, so a second start would not be hidden by the run cap. After the run settles, `workflows run <id>
   --idempotency-key <key> --input '{}' --environment dev` must answer the original execution ID with
   `idempotent_replay: true` ("If you send the same key again, no second run starts"). The reader's HTTP history
   of the workflow and their own `executions list --json` must hold only the original run, which reopens over HTTP
   and through `executions get`.
2. **Launch channels.** One run over HTTP (`request_source` `api`) and two through `workflows run` (`cli`). The
   reader's `GET /v1/stats/executions?group_by=request_source` must count `api` 1 and `cli` 2, each channel once,
   with a total of 3; the counts must equal the channels of the three runs reopened over HTTP, and each run reopens
   through the reader's `executions get`.
3. **Statistics window.** Three HTTP runs, 1.5 seconds apart. The reader reads each through `executions get`. The
   broad window must count 3; a window from the midpoint between the first run's end and the second run's start to
   the midpoint between the second run's end and the third run's start must count only the second run (count 1,
   with the second run's status).
4. **Local calendar date.** One HTTP run, read back through the reader's `executions get`. The journey asks for
   the zone whose date differs from UTC at the run's start: Pacific/Honolulu (UTC-10) before 10:00 UTC,
   Pacific/Kiritimati (UTC+14) from 10:00 UTC on. The daily reports (`bucket=day`) in UTC and in that zone must
   each count one run, echo the requested `tz`, and place the run under the run's calendar date in that zone.
   A daily bucket is labelled by the date its `ts` names: the report writes the start of the local day as a
   wall-clock timestamp (`2026-12-28T00:00:00.000Z` for December 28 in Pacific/Honolulu).
