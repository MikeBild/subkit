# intake-clearing-editor-note-retains-original-capture

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Remove an editor note by saving an explicit empty string and independently verify the original capture and source stay intact.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save an explicit empty editor note and independently reopen the source capture.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-intake-metadata`

**Then (acceptance criteria):**

1. An explicit empty note clears the editor note, advances the version once, and retains the original capture snapshot.

Harness: [`qa/exploratory/intake-metadata/journey.mjs`](../../../qa/exploratory/intake-metadata/journey.mjs)
