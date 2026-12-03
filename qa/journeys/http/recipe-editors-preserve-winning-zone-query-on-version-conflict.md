# recipe-editors-preserve-winning-zone-query-on-version-conflict

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the winning bound-recipe query when a second session saves a stale edit  
**Who:** Workspace owner operating Cloudflare DNS recipes  
**Given:** Signed Linux Engine in an isolated Compose workspace, scoped synthetic bearer token and independent Cloudflare-compatible receiver.  
**When:** Clone the shipped zones recipe, configure its connector and response selector, submit two concurrent draft updates from one version and activate the version returned by the fresh draft read.  
**Read back through:** HTTP API in two authenticated sessions, signed Chromium session for activation  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. One 200 and one 409 draft_conflict leave exactly the winning query saved. Only that query should reach the receiver on activation and execution.

Harness: [`qa/exploratory/recipes-cloudflare/journey.mjs`](../../../qa/exploratory/recipes-cloudflare/journey.mjs)
