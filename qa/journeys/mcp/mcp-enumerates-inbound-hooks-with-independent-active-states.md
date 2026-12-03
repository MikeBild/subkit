# mcp-enumerates-inbound-hooks-with-independent-active-states

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find active and inactive inbound endpoints from MCP  
**Who:** Integration administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find active and inactive inbound endpoints by slug and check their stored operational states.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-inventory`

**Then (acceptance criteria):**

1. MCP inventory includes both configured inbound hooks and distinguishes the active endpoint from the inactive endpoint.

Harness: [`qa/exploratory/mcp-integration-inventory/journey.mjs`](../../../qa/exploratory/mcp-integration-inventory/journey.mjs)
