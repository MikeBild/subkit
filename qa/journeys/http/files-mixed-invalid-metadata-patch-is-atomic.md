# files-mixed-invalid-metadata-patch-is-atomic

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a mixed file patch containing a blank filename without saving its otherwise valid description.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Submit a blank filename with a valid description, then retry with a valid filename.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-edit-search`

**Then (acceptance criteria):**

1. A blank filename rejects the full PATCH with 400 bad_request. The supplied description is stored only after a valid patch.

Harness: [`qa/exploratory/file-edit-search/journey.mjs`](../../../qa/exploratory/file-edit-search/journey.mjs)
