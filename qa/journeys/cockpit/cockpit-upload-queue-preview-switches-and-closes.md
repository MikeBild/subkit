# cockpit-upload-queue-preview-switches-and-closes

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Switch and close the local preview for queued text files  
**Who:** File uploader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Switch and close the local preview for queued text files  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-file-upload-queue-b`

**Then (acceptance criteria):**

1. Selecting another queue entry replaces the visible local preview, then selecting it again closes the preview

Harness: [`qa/exploratory/cockpit-file-upload-queue-b/journey.mjs`](../../../qa/exploratory/cockpit-file-upload-queue-b/journey.mjs)
