# intake-file-collector-rejects-one-byte-over-size-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An HTTP inbox collection at the binary size boundary is readable by another member and an over-limit collection creates no inbox item.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Submit synthetic inbox file requests and reopen the resulting items and bytes as a separate member.  
**Read back through:** Engine HTTP and independent HTTP member readback  
**Status:** automated · suite `launcher-engine-http-intake`

**Then (acceptance criteria):**

1. 5 MiB succeeds and downloads intact. 5 MiB plus one byte gets 413 too_large and creates neither item nor file.

Harness: [`qa/exploratory/engine-http-intake/journey.mjs`](../../../qa/exploratory/engine-http-intake/journey.mjs)
