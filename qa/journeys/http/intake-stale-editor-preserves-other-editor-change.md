# intake-stale-editor-preserves-other-editor-change

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a stale item edit and independently verify that the newer edit stays saved.  
**Who:** Intake editor  
**Given:** Managed Cloud isolated Engine and PostgreSQL, synthetic editors and independent reader.  
**When:** Save a title as a second editor, then submit a stale title edit as the first editor.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A stale editor receives 409 conflict after a second editor saves a new version. The independent observer still sees the complete newer record.

Harness: [`qa/exploratory/intake-version-limits/journey.mjs`](../../../qa/exploratory/intake-version-limits/journey.mjs)
