# intake-file-collector-keeps-explicit-title-separate-from-filename

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A file collection without a title uses the filename, while an explicit title is shown independently of the original filename and content.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Submit synthetic inbox file requests and reopen the resulting items and bytes as a separate member.  
**Read back through:** Engine HTTP and independent HTTP member readback  
**Status:** automated · suite `launcher-engine-http-intake`

**Then (acceptance criteria):**

1. An omitted title defaults to the filename; an explicit title does not replace the attachment filename or contents.

Harness: [`qa/exploratory/engine-http-intake/journey.mjs`](../../../qa/exploratory/engine-http-intake/journey.mjs)
