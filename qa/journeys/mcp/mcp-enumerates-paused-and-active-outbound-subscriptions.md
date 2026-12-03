# mcp-enumerates-paused-and-active-outbound-subscriptions

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen active and paused outbound subscriptions from MCP  
**Who:** Integration administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find paused and active outbound subscriptions and match their states against HTTP.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-inventory`

**Then (acceptance criteria):**

1. MCP inventory shows both subscription records with the active state and event selector stored for each.

Harness: [`qa/exploratory/mcp-integration-inventory/journey.mjs`](../../../qa/exploratory/mcp-integration-inventory/journey.mjs)
