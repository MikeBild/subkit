# files-search-finds-media-type-with-neutral-filename

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Locate a file by media type when the query is absent from both filenames.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload two neutrally named files and search for application/json.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-inventory-controls`

**Then (acceptance criteria):**

1. A search term found only in a file media type selects that file and excludes the plain-text control.

Harness: [`qa/exploratory/file-inventory-controls/journey.mjs`](../../../qa/exploratory/file-inventory-controls/journey.mjs)
