# QA-14513 design

All work stays under `qa/` (plus this note). One launcher suite `launcher-qa14513-cli` in
`qa/journeys/catalog.json`, harness in `qa/cli/qa14513/`, following the QA-14512 cli launcher (`qa/cli/qa14512/`:
release pin, server-mode Engine, signed CLI behind a recording proxy, HTTP Cockpit session for approvals, blocked
receipts and exit 77 without PostgreSQL or object storage, Engine-log check). The exploratory source the catalog
pointed at (`qa/exploratory/subscription-deliveries/journey.mjs`, `pageDeliveries` and `pauseSubscription`) stays as
it is; its checks are the starting point.

- `local.sh`: the QA-14512 shell, pointed at this folder.
- `journey.mjs`: the QA-14512 journey without the Google Chat fixture: bootstrap, `egress.mode: permissive`, the
  owner's own key, an invited administrator as independent reader; ports `cli`, `request`, `probe`, `session`,
  `receiver`, `secret`, `execution`, `now`, `wait`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through the ports; `judge(index, seen)` is the pure verdict.

Expectations come from the criteria, the CLI reference (`subscriptions deliveries` with `--limit` and `--offset`,
newest first; `subscriptions patch --active`, `subkit-cli.md`) and the REST reference (`{id}/deliveries` newest
first with `limit` and `offset`, `rest-api.md`). The reader's HTTP delivery history and the loopback receivers are
the independent channels; the CLI is the surface under test.

## Tests

- `qa/runner/qa14513.test.mjs`: catalog registration and `--only` selection (AC-1..AC-3), English journey text, the
  page offsets, and `exercise` + `judge` against an in-memory Engine, CLI and receivers, with one fault per part of
  each criterion (oldest first, an offset that skips, an ignored offset, an ignored limit, refused paging flags, a
  double delivery; a pause that keeps delivering, a resume that replays the paused event, a resume that does not
  restore, a refused patch, an HTTP state that disagrees) and a backlog that must not change the verdict.
- `qa/runner/qa14513-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
