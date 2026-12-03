# mcp-operator-recover-unknown-recipe-and-inspect-exact-step-shape

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from an unknown recipe slug using the returned alternatives, then inspect the selected recipe prerequisites and step shape without creating any workflows.  
**Who:** MCP integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query released connector recipes using MCP and cross-check the selected catalog or recipe against a separately authenticated HTTP read.  
**Read back through:** Streamable HTTP MCP and separate Engine HTTP member readback  
**Status:** automated · suite `launcher-mcp-recipe-discovery`

**Then (acceptance criteria):**

1. An unknown recipe yields connector_recipe_unknown with exact available alternatives. A valid alternative returns prerequisites and step shape, and neither inspection creates a workflow.

Harness: [`qa/exploratory/mcp-recipe-discovery/journey.mjs`](../../../qa/exploratory/mcp-recipe-discovery/journey.mjs)
