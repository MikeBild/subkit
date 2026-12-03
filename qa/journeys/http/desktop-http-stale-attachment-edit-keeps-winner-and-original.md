# desktop-http-stale-attachment-edit-keeps-winner-and-original

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A stale edit does not overwrite the winning title or alter the original attachment.  
**Who:** Clipper collector or Desktop inbox user  
**Given:** Signed Engine in isolated Managed Cloud with synthetic Clipper and Desktop HTTP payloads.  
**When:** A stale edit does not overwrite the winning title or alter the original attachment.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-snapshot-attachment-b`

**Then (acceptance criteria):**

1. A stale edit does not overwrite the winning title or alter the original attachment.

Harness: [`qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs)
