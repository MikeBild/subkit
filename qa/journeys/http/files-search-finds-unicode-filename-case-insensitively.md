# files-search-finds-unicode-filename-case-insensitively

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the Unicode filename with lowercase text while excluding an unrelated file.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Search for lowercase münchen after creating files named with uppercase MÜNCHEN and with Basel.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-edit-search`

**Then (acceptance criteria):**

1. A lowercase query finds the stored uppercase Unicode filename and excludes the unrelated control.

Harness: [`qa/exploratory/file-edit-search/journey.mjs`](../../../qa/exploratory/file-edit-search/journey.mjs)
