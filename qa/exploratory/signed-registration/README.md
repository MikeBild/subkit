# Replay signed registration QA

Use an empty disposable Cloud Linux tenant on loopback and the signed v12.1.6 Compose asset. From the QA repo root, resolve the release with `python3 qa/release.py resolve-tag v12.1.6` using a private `QA_RUNTIME` and `GITHUB_OUTPUT`, then use the verified metadata as `QA_RELEASE` for `python3 qa/release.py download docker-compose.yml`. Use the resolved image digest, unique Compose project and loopback ports, and fresh synthetic bootstrap, database and master credentials. Copy [the local-services override](compose.cloud.yml) into the disposable Compose directory if required on managed Cloud Linux.

Set `SUBKIT_IMAGE` to the resolved digest reference. Configure `BIND_ADDRESS=127.0.0.1`, unused `SUBKIT_HOST_PORT` and `SUBKIT_DB_PORT`, and fresh synthetic `MASTER_KEY`, `SUBKIT_DB_PASSWORD`, and `SUBKIT_BOOTSTRAP_KEY` in a private Compose environment. Start the stack with `docker compose -p <unique-project> up -d` and wait for `/health` to report ready.

Install the pinned Playwright dependency with `npm ci --prefix qa`. With an empty private `QA_RUNTIME/evidence` directory, set `QA_BASE` to the loopback Engine and `SUBKIT_BOOTSTRAP_KEY` to the synthetic bootstrap key. `CHROMIUM_BIN` defaults to `/usr/bin/chromium`. Run:

```bash
node qa/exploratory/signed-registration/journey.mjs
```

The Gmail profile is drafted and reviewed only. It stays inactive and receives no inbound request. The approved alternate workflow has a local transform and no network steps. The Webhooks sender signs the exact body in memory. It never writes the secret, signature, or request headers to evidence. No provider secrets or egress setting changes are needed. The script writes `journey.json` and the operator capture under `QA_RUNTIME/evidence`. An inconclusive goal returns a nonzero exit. Stop and remove the unique project with `docker compose -p <unique-project> down --volumes --remove-orphans` and delete its private credentials afterward.
