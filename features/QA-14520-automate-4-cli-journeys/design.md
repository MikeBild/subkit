# QA-14520 design

All work stays under `qa/` (plus this note, the feature index and the German-text budgets). Two launcher suites in
`qa/journeys/catalog.json`, both built on `qa/lib/launcher.sh` like `launcher-qa14513-cli`:

| Suite | Harness | Journeys |
|---|---|---|
| `launcher-qa14520-cli` | `qa/cli/qa14520/` | retarget, notification inbox, replay |
| `launcher-qa14520-doctor-cli` | `qa/cli/qa14520-doctor/` | doctor with stopped PostgreSQL |

The doctor journey stops its database, so it gets an Engine and a PostgreSQL of its own; a crash in the outage cannot
take the other journeys with it.

- `local.sh` / `journey.mjs` / `cases.mjs`: as in QA-14513. `exercise(index, ports)` does I/O only through ports,
  `judge(index, seen)` is the pure verdict against the catalog criterion.
- `qa14520`: server mode, `egress.mode: permissive`, loopback receivers whose answer the case can switch (503, 204),
  the owner as maintainer and on-call operator, an invited administrator as independent HTTP reader, and an invited
  member with two keys: one for the CLI, one for the HTTP readback.
- `qa14520-doctor`: local workspace, a profile saved with `subkit login`, public `/health` and `/ready` read without a
  credential. `database.sh` stops and starts only PostgreSQL: the Compose service on a fixed port, or, without Docker,
  a server of its own from the installed PostgreSQL binaries. Neither available: blocked, exit 77.

Expectations come from the criteria, the CLI reference (`subkit-cli.md`), the REST reference (`rest-api.md`) and
"Notifications and quiet hours" (the Inbox and its count keep updating during a pause). The exploratory harnesses the
catalog pointed at stay as they are; their checks are the starting point.

## Tests

- `qa/runner/qa14520.test.mjs`, `qa/runner/qa14520-doctor.test.mjs`: catalog registration and `--only` selection
  (AC-1..AC-5), English journey text, `exercise` + `judge` against an in-memory world, one fault per part of a criterion.
- `qa/runner/qa14520-prerequisites.test.ts`: both `local.sh` without their services write a blocked receipt and exit 77.
- Live: `bun qa/runner/cli.ts run --target main --only <id>` for each journey (AC-5).

## Decisions

- No TCP proxy in front of a shared database: the criterion says PostgreSQL is stopped, so a real server stops.
- The replayed event is recognized by its replay marker, so the automatic retry of the failed attempt cannot be
  mistaken for the replay.

## Parts

One part.
