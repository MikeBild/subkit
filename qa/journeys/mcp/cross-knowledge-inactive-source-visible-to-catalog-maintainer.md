# cross-knowledge-inactive-source-visible-to-catalog-maintainer

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an inactive source visible to the catalog maintainer  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Pause a source and confirm that MCP retains the descriptor as inactive, while HTTP active and inactive filters separate it from the control.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-catalog`

**Then (acceptance criteria):**

1. Archiving a source leaves its inactive descriptor visible in the maintenance inventory, while independent HTTP filters keep it outside the active list.

Harness: [`qa/exploratory/cross-knowledge-catalog/journey.mjs`](../../../qa/exploratory/cross-knowledge-catalog/journey.mjs)
