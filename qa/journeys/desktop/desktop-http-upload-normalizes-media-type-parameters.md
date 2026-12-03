# desktop-http-upload-normalizes-media-type-parameters

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect a text file from an operating-system media type with a charset parameter and reopen its text and normalized media type.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Collect a text file from an operating-system media type with a charset parameter and reopen its text and normalized media type.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-b`

**Then (acceptance criteria):**

1. A plain-text upload with a charset parameter retains Unicode text and is labelled with its normalized media type.

Harness: [`qa/exploratory/clipper-desktop-http-collection-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-b/journey.mjs)
