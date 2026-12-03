# mcp-operator-finds-workflow-dependencies-by-connector-id-and-slug

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find workflow dependencies by connector ID and slug  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Filter the MCP workflow inventory by a connector UUID, by its slug, and by the slug of an unrelated connector.  
**Read back through:** Streamable HTTP MCP and independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-discovery`

**Then (acceptance criteria):**

1. MCP tool schema lines 57–77: filter by connector ID or slug, including direct bindings and named base URL references.

Harness: [`qa/exploratory/mcp-integration-discovery/journey.mjs`](../../../qa/exploratory/mcp-integration-discovery/journey.mjs)
