# clipper-http-partial-snapshot-retains-inherited-publication-label

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** When a partial original snapshot omits publication text, it retains the submitted publication label after collection.  
**Who:** Clipper collector or Desktop inbox user  
**Given:** Signed Engine in isolated Managed Cloud with synthetic Clipper and Desktop HTTP payloads.  
**When:** When a partial original snapshot omits publication text, it retains the submitted publication label after collection.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-snapshot-attachment-b`

**Then (acceptance criteria):**

1. When a partial original snapshot omits publication text, it retains the submitted publication label after collection.

Harness: [`qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs)
