# cross-knowledge-source-scope-move-retains-source-identity

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Move a global source to one workflow  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Scope a global source to one workflow, checking its stable identity and independent presence only in the selected HTTP workflow list.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-catalog`

**Then (acceptance criteria):**

1. Retargeting a global source to a named workflow preserves its ID, updates MCP detail, and removes it from the independent global-scope report.

Harness: [`qa/exploratory/cross-knowledge-catalog/journey.mjs`](../../../qa/exploratory/cross-knowledge-catalog/journey.mjs)
