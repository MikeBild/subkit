# desktop-http-attachment-invalid-base64-retry-creates-one-item-and-file

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A file request that decodes to no bytes can be corrected without creating a stray item or file.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** A file request that decodes to no bytes can be corrected without creating a stray item or file.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-identity-b`

**Then (acceptance criteria):**

1. A payload that decodes to no file returns bad_input and creates nothing. A corrected request saves exactly one item and one file.

Harness: [`qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs)
