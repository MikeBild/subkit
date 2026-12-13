# http-result-markdown-marks-ascii-one-byte-over-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Check the Markdown byte limit  
**Who:** Workspace member reopening run reports  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Submit ASCII Markdown at the byte limit and one byte over.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-result-markdown-contract`

**Then (acceptance criteria):**

1. The 65536-byte value is intact. One excess byte is removed and the truncation flag is set.

Harness: [`qa/exploratory/http-result-markdown-contract/journey.mjs`](../../../qa/exploratory/http-result-markdown-contract/journey.mjs)
