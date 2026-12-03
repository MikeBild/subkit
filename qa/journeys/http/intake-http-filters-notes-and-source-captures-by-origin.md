# intake-http-filters-notes-and-source-captures-by-origin

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Separate notes and source captures by their stored origin, and confirm both originals remain readable.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create a note and a source capture, then filter each origin through HTTP.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-intake-discovery`

**Then (acceptance criteria):**

1. The note origin lists the note only and the capture origin lists the source capture only. Both original snapshots remain readable.

Harness: [`qa/exploratory/intake-discovery/journey.mjs`](../../../qa/exploratory/intake-discovery/journey.mjs)
