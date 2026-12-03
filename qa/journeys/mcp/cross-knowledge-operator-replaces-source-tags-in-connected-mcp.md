# cross-knowledge-operator-replaces-source-tags-in-connected-mcp

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replace tags across the HTTP and MCP knowledge catalogs  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Replace saved source tags in HTTP and verify the exact new tags in the same MCP catalog session.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-catalog`

**Then (acceptance criteria):**

1. A tag replacement updates the exact tags in an already-connected MCP catalog, matches a second HTTP reader and does not change the sibling source.

Harness: [`qa/exploratory/cross-knowledge-catalog/journey.mjs`](../../../qa/exploratory/cross-knowledge-catalog/journey.mjs)
