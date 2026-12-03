# cockpit-upload-queue-clear-keeps-completed-files

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear the completed queue without removing stored files  
**Who:** File uploader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Clear the completed queue without removing stored files  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-file-upload-queue-b`

**Then (acceptance criteria):**

1. Clearing completed upload notices leaves the uploaded file and bytes intact

Harness: [`qa/exploratory/cockpit-file-upload-queue-b/journey.mjs`](../../../qa/exploratory/cockpit-file-upload-queue-b/journey.mjs)
