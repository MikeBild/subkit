# desktop-http-trims-localized-quick-note-title-only

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Trim a localized quick-note title and retain the exact body  
**Who:** Intake operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Trim the outer whitespace of a localized quick-note title and preserve the body verbatim.  
**Read back through:** HTTP (Desktop quick note intake)  
**Status:** automated · suite `launcher-clipper-desktop-http-edit-contract`

**Then (acceptance criteria):**

1. Saving a localized quick note trims outer title whitespace while storing the note body and its original body verbatim.

Harness: [`qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs)
