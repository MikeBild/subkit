# mcp-knowledge-read-drains-whole-source-across-row-ceiling

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile whole-bundle MCP pages across the row boundary with an independent HTTP inventory.  
**Who:** Knowledge reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reconcile whole-bundle MCP pages across the row boundary with an independent HTTP inventory.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-knowledge-reader-b`

**Then (acceptance criteria):**

1. A whole-source read continues after the first 50 rows and reconstructs the same ordered inventory without overlapping results.

Harness: [`qa/exploratory/mcp-knowledge-reader-b/journey.mjs`](../../../qa/exploratory/mcp-knowledge-reader-b/journey.mjs)
