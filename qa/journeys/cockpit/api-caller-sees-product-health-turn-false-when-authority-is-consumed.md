# api-caller-sees-product-health-turn-false-when-authority-is-consumed

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Observe product health when a live authority runs out  
**Who:** API caller in a configured product  
**Given:** Managed Cloud, signed Linux Engine, two synthetic OIDC users and independent HTTP provider.  
**When:** Check product health before approval. Approve one run, start and reopen the result, then check health through two callers. Approve one more run and repeat through the second caller.  
**Read back through:** Public product health and executions HTTP API, approval through a cockpit session, independent synthetic HTTP provider  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The product health endpoint is unhealthy without a live execution authority, healthy while approval is usable, unhealthy when its final run consumes it, and healthy again after a new approval.

Harness: [`qa/exploratory/operator-product-health-live-authority/journey.mjs`](../../../qa/exploratory/operator-product-health-live-authority/journey.mjs)
