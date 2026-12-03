# files-reject-stale-description-acceptance

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse approval of an older description after another editor updates it.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Change a file description using a second editor then attempt to accept stale text.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-metadata-edits`

**Then (acceptance criteria):**

1. Accepting an outdated description returns 409 description_changed. The newer description remains and can itself be accepted.

Harness: [`qa/exploratory/file-metadata-edits/journey.mjs`](../../../qa/exploratory/file-metadata-edits/journey.mjs)
