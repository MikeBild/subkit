# knowledge-mcp-reader-matches-category-to-http-catalog

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the same knowledge category through MCP and HTTP  
**Who:** Knowledge reader  
**Given:** Isolated signed Engine with synthetic data and independent user readback.  
**When:** Discover knowledge sources by catalog category using the advertised MCP tool. Compare selected source IDs and descriptions with independent HTTP readback, and confirm an unrelated category stays outside the selection.  
**Read back through:** MCP and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Discover knowledge sources by catalog category using the advertised MCP tool. Compare selected source IDs and descriptions with independent HTTP readback, and confirm an unrelated category stays outside the selection.

Harness: [`qa/knowledge-search/surfaces-and-recovery.mjs`](../../../qa/knowledge-search/surfaces-and-recovery.mjs)
