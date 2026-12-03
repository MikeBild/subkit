# mcp-operator-ranks-exact-template-recipe-roster-without-workflow-bodies

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rank only the selected connector template recipes from MCP summary metadata, checked against the independent HTTP catalog.  
**Who:** MCP integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query released connector recipes using MCP and cross-check the selected catalog or recipe against a separately authenticated HTTP read.  
**Read back through:** Streamable HTTP MCP and separate Engine HTTP member readback  
**Status:** automated · suite `launcher-mcp-recipe-discovery`

**Then (acceptance criteria):**

1. The released list tool returns only the selected template recipes and their metadata, with no workflow bodies.

Harness: [`qa/exploratory/mcp-recipe-discovery/journey.mjs`](../../../qa/exploratory/mcp-recipe-discovery/journey.mjs)
