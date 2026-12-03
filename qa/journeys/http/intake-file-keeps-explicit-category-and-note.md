# intake-file-keeps-explicit-category-and-note

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an attached file's explicit category and annotation on independent readback.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Collect an attachment with an explicit category and a separate Unicode note.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A file can be filed into an explicit category with a separate annotation, both independently readable.

Harness: [`qa/exploratory/intake-file-content/journey.mjs`](../../../qa/exploratory/intake-file-content/journey.mjs)
