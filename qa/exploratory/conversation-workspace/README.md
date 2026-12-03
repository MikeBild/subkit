# Replay the conversational workspace journey

Run from the private QA repo root on managed Linux. Start a fresh synthetic v12.1.6 Engine on loopback using the checksum-verified release Compose file, unique project/ports, and the Engine image digest in [the run evidence](../../../reports/runs/cloud-conversation-workspace-v12.1.6-20261123/runtime.txt). The [managed Linux proxy overlay](../clipper/compose.cloud.yml) clears injected proxies for database and object-store startup where needed.

Install the pinned browser library with `npm ci --prefix qa`. Create a private `QA_RUNTIME` directory with an `evidence` child. Set `QA_BASE` to the local Engine URL and `SUBKIT_BOOTSTRAP_KEY` to the disposable bootstrap token, then run:

```bash
node qa/exploratory/conversation-workspace/journey.mjs
```

The replay bootstraps the bundled mock provider and two member accounts, drives system Chromium, and checks persistence through the members' own documented HTTP routes. It records independent failures and returns nonzero when a goal fails. Remove only the unique Compose project and its synthetic credentials afterward.
