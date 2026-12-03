# intake-capture-retains-author-and-publication-text

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Independently reopen the original source attribution and publication value after capturing an attributed source.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Capture a source with an explicit publication offset and reopen its snapshot.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-intake-metadata`

**Then (acceptance criteria):**

1. The original snapshot retains the submitted source URL, author and publication text, including the UTC offset.

Harness: [`qa/exploratory/intake-metadata/journey.mjs`](../../../qa/exploratory/intake-metadata/journey.mjs)
