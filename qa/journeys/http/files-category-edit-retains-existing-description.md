# files-category-edit-retains-existing-description

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Update file category without losing the previously stored description.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Change only the file category and independently reopen the record and its new category listing.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-metadata-edits`

**Then (acceptance criteria):**

1. A category-only patch keeps the previous description and file identity, and the separate reader can find the reclassified item.

Harness: [`qa/exploratory/file-metadata-edits/journey.mjs`](../../../qa/exploratory/file-metadata-edits/journey.mjs)
