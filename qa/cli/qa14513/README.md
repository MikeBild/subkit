# QA-14513 cli journeys

Launcher suite `launcher-qa14513-cli` (`qa/journeys/catalog.json`):

- `integration-outbound-page-newest-deliveries-without-gaps`
- `integration-outbound-pause-and-resume-without-backfill`

```sh
bun qa/runner/cli.ts run --target main --only integration-outbound-page-newest-deliveries-without-gaps
bun qa/runner/cli.ts run --target main --only integration-outbound-pause-and-resume-without-backfill
```

`local.sh` is the QA-14512 launcher shell: it starts a server-mode Engine from the release pin through
`qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject (`qa_launcher_prepare_cli`, version and
digest checked). Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt
and exits 77. The Engine's request log is checked against the requests the journey made (`qa/mcp/qa5/verify.py`).

`journey.mjs` bootstraps the workspace and, during setup, sets the documented self-hosted `egress.mode:
permissive` (`run-the-engine.en.md`), so the Engine reaches the journey's loopback receivers. The owner (an
administrator, the integration maintainer) acts over HTTP and through the signed CLI with a key of their own; the
CLI talks to a loopback proxy that claims every CLI request in `attempt.json`. A separately invited administrator
is the independent reader over HTTP. Each case gets its own loopback webhook receivers (answer 204, record every
delivery), closed after the case. Signing secrets, one-time key values, invitation tokens and session cookies are
withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`). Each event is
one run of an approved single-transform workflow (`execution.succeeded`); the approval goes through the owner's
Cockpit session.

1. **Paging newest first.** One subscription created through `subscriptions create`. Three events, one at a time:
   each is confirmed when the receiver got it and the reader's `GET /v1/subscriptions/{id}/deliveries` holds one
   more success row; that row is the event's delivery. Then `subscriptions deliveries <id> --limit 2 --offset N
   --json` at the offsets 0, 2, … and the offset right after the end (0, 2, 3 for three deliveries). The verdict
   requires each event once at the receiver, pages of at most two rows with the sizes 2, 1, 0, the page after the
   end empty, each of the three deliveries listed exactly once, the concatenated pages equal to the reader's HTTP
   history, newest first (event 3, 2, 1 and `created_at` not increasing).
2. **Pause and resume without backfill.** The selected subscription and a control subscription, both created
   through the CLI, each to its own receiver. Both must receive the first event. `subscriptions patch <id>
   --active false` must print `active: false` and the reader's HTTP GET must agree. The control event must reach
   the control receiver and not the paused one (after a quiet window), and the paused history must not grow.
   `subscriptions patch <id> --active true` must print and read back `active: true`. The third event must reach
   both receivers once; after another quiet window the paused event must still never have reached the selected
   receiver, and its history must have grown by exactly the one new success.

A subscription may also receive `execution.succeeded` events of runs that finished before it existed (observed on
main for QA-14512). The verdicts therefore count the case's own events, page through whatever history the reader
sees (the offsets follow its length) and compare growth of the history rather than absolute counts. Every fixture
subscription is deactivated after its case.

The catalog's `given` for the paging journey names a Google Chat REST fixture; the criterion is about the delivery
history, so the local webhook receiver stands in for the provider receiver and no Google Chat traffic is produced.
