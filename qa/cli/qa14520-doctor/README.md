# QA-14520 doctor journey: the database behind a live Engine is down

Launcher suite `launcher-qa14520-doctor-cli` (`qa/journeys/catalog.json`):

```sh
bun qa/runner/cli.ts run --target main --only operator-doctor-identifies-database-behind-live-engine-as-not-ready
```

The journey stops PostgreSQL, so it never uses a configured shared database. `database.sh` owns the server:

- with Docker, the `postgres` service of the launcher's own Compose project, on a fixed port;
- without Docker, a new server from the newest installed PostgreSQL binaries (`/usr/lib/postgresql/*/bin` or
  `QA_POSTGRES_BIN`) in a temporary folder, removed afterwards (`postgres-teardown.json`);
- with neither, a blocked receipt and exit 77.

`local.sh` starts a local-workspace Engine from the release pin. `journey.mjs` issues the operator's key, saves a
profile with `subkit login`, and runs `subkit doctor --json` on that profile before, during and after the outage. Each
time it reads public `/health` and `/ready` without a credential, probes the database port, and checks that the Engine
process still runs. The Engine does not log `/health`, so `attempt.json` keeps those requests in `liveness`; all others
are checked against the Engine log.

The verdict (`cases.mjs`) requires health 200 throughout, readiness 503 with a failed database check only during the
outage, and doctor to exit 2 with a live Engine, the failed database check and the advice to check `DATABASE_URL` and
PostgreSQL. Before and after, doctor must report the Engine as reachable and exit 0.
