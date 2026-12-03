# Catalog curator category regression

Run on managed Cloud Linux with Docker Compose, Node, OpenSSL and Python.
`bash qa/exploratory/categories/run.sh` creates a disposable release stack
and fresh synthetic workspace. Optional `QA_RELEASE_CACHE` reuses a verified
v12.1.6 asset cache. Output defaults to the printed evidence directory under
`.runtime`. Teardown removes only the generated Compose project. No external
provider credentials or calls to the fixture connector are needed.

The curator has workspace administrator permissions. Public HTTP API calls
provision an ordinary workflow, two connectors and two intake items, set
human category purposes and aliases, and read each object by its original
ID after every category mutation. The released CLI does the normal listings,
rename to an unused name, merge into an existing category and invalid edit.
A stale-revision HTTP edit separately checks the public concurrency contract.

- Compare the CLI total and shown text columns and every JSON count with
  publicly read object rows. An intake-only category makes the visibility
  difference independently testable.
  [CLI listing](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/categories.ts) ·
  [Public categories response](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/routes/categories.ts)
- Rename preserves the source purpose and its ownership, extends aliases, and
  moves each matching object without changing its raw ID. The merge retains
  the target's purpose, combines aliases and accumulates counts. A stale
  revision must fail without changing object categories or category metadata.
  [CLI revision and ownership contract](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/tests/engine-client-categories.test.ts) ·
  [Engine metadata rules](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/workflows/tests/catalog-view.category-metadata.integration.test.ts)
- An intake move preserves collected state, raw content and the absent
  admission target. [Intake journey](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/tests/journeys/intake-category-rbac-cross-surface.journey.test.ts)
