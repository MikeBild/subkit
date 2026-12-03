# cockpit-upload-queue-completes-multiple-distinct-files

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify that a single chooser selection commits two distinct files  
**Who:** File uploader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Verify that a single chooser selection commits two distinct files  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-file-upload-queue-b`

**Then (acceptance criteria):**

1. One chooser selection uploads two distinct files with independent contents

Harness: [`qa/exploratory/cockpit-file-upload-queue-b/journey.mjs`](../../../qa/exploratory/cockpit-file-upload-queue-b/journey.mjs)
