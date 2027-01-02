# Notion recipe journeys

Replay on disposable managed Linux x86-64 with Docker Compose, Node, and Chromium.

```sh
bun qa/runner/cli.ts run --target main --suites notion-editor
```

The Cloud runner resolves the published release first and supplies its verified metadata; do not invoke `run.sh` with invented release metadata.

The runner resolves and verifies the Engine and Linux CLI for the release supplied by the managed Cloud runner. It starts a temporary database, object store, released Engine and loopback receiver. It applies the documented self-hosted permissive egress setting to the disposable Engine for the local simulation. The Engine and provider both bind to loopback. All Notion requests target the synthetic local receiver. The receiver implements the exercised subset of the legacy Notion 2022-06-28 API, including required bearer authorization and revision header, title search, select filtering, page creation and partial updates, and cursor pagination. It uses in-memory fixture data and records no credential values.

The editor saves the published recipe's workflow under a test identity, preserving the released request step. An independent owner reviews it in the real Cockpit authority dialog. That dialog reviews Production; where it blocks the development-only connector, the same signed-in reviewer grants the development review, and the receipt names the surface. When the untouched recipe needs limits, its first run is held, and the reviewer applies the limits SubKit proposes from it before the grant. Where the original cannot be granted, a separately recorded workflow binds the connector explicitly and bounds its requests. A further copy adds the API version where the wire trace shows it was missing. The CLI executes reads and reopens persisted executions. For writes the runner passes the authority chosen in Cockpit through the official execution endpoint. It independently compares persisted outputs with fresh HTTP requests to the simulated provider.

`observations.json` records the five configured journey readbacks and the separate untouched published-recipe control. `spec-results.json` reports the configured goals as passed only with their own readback; the stock contract passes only when every goal ran its untouched recipe and at least one run used a bounded approval, fails for a rejected approval or a shipped run without its Notion outcome, and is otherwise blocked with the reason. `recipes.json` records the exact published definitions and each copy's step changes. `notion-http.jsonl` separates Engine requests and independent readback. `teardown.json` records cleanup.
