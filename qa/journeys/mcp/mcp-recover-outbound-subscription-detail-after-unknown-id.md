# mcp-recover-outbound-subscription-detail-after-unknown-id

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover outbound subscription detail after an unknown ID  
**Who:** Integration administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the typed not-found error and recover the exact known subscription in the same MCP session.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-inventory`

**Then (acceptance criteria):**

1. An unknown UUID returns subscription_not_found. The same session can still reopen a known destination by its exact ID. An independent reader sees no record for the unknown ID.

Harness: [`qa/exploratory/mcp-integration-inventory/journey.mjs`](../../../qa/exploratory/mcp-integration-inventory/journey.mjs)
