# cross-knowledge-curator-publishes-manual-description-to-tool-catalog

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Publish a manual description to the knowledge tool catalog  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** A curator saves explicit descriptive metadata and can read its exact wording and manual origin across surfaces.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-catalog`

**Then (acceptance criteria):**

1. A manually saved description appears with its exact wording in MCP list and detail. The separate HTTP detail identifies the manual origin and preserves the source ID.

Harness: [`qa/exploratory/cross-knowledge-catalog/journey.mjs`](../../../qa/exploratory/cross-knowledge-catalog/journey.mjs)
