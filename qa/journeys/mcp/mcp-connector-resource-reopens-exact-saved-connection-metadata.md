# mcp-connector-resource-reopens-exact-saved-connection-metadata

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the synthetic connector resource and reconcile its saved non-secret metadata with a second HTTP operator.  
**Who:** MCP catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic connector resource and reconcile its saved non-secret metadata with a second HTTP operator.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-resource-lifecycle-b`

**Then (acceptance criteria):**

1. A synthetic connector opens as JSON and shows its exact saved address, display name and driver.

Harness: [`qa/exploratory/mcp-resource-lifecycle-b/journey.mjs`](../../../qa/exploratory/mcp-resource-lifecycle-b/journey.mjs)
