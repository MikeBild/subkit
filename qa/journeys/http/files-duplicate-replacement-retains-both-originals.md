# files-duplicate-replacement-retains-both-originals

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject replacement using another file's bytes and preserve both files, then accept distinct replacement bytes.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Attempt to replace one file with the bytes of a second file, then retry with distinct bytes.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-replacement-controls`

**Then (acceptance criteria):**

1. A replacement matching a different live file returns 409 duplicate_content. Both files and target history are retained. Distinct bytes can still replace the target.

Harness: [`qa/exploratory/file-replacement-controls/journey.mjs`](../../../qa/exploratory/file-replacement-controls/journey.mjs)
