# cross-knowledge-source-category-move-refreshes-old-and-new-blocks

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Move a source across active catalog blocks  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Move a source and confirm that open MCP and independent HTTP views remove it from the old block and include it in the new block.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-catalog`

**Then (acceptance criteria):**

1. An existing MCP session and independent HTTP reader agree that the moved source left the original block, joined the destination, and kept its ID.

Harness: [`qa/exploratory/cross-knowledge-catalog/journey.mjs`](../../../qa/exploratory/cross-knowledge-catalog/journey.mjs)
