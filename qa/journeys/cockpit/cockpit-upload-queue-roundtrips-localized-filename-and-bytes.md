# cockpit-upload-queue-roundtrips-localized-filename-and-bytes

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Upload and reopen a localized filename and text  
**Who:** File uploader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload and reopen a localized filename and text  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-file-upload-queue-b`

**Then (acceptance criteria):**

1. A localized filename and original text reopen from the stored Cockpit file

Harness: [`qa/exploratory/cockpit-file-upload-queue-b/journey.mjs`](../../../qa/exploratory/cockpit-file-upload-queue-b/journey.mjs)
