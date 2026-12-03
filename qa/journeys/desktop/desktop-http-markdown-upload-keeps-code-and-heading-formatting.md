# desktop-http-markdown-upload-keeps-code-and-heading-formatting

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect a Markdown attachment containing indentation and code fences without rewriting the working text or original bytes.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Collect a Markdown attachment containing indentation and code fences without rewriting the working text or original bytes.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-source-b`

**Then (acceptance criteria):**

1. An uploaded Markdown document preserves the code fences, heading and indentation independently in the inbox and the file download.

Harness: [`qa/exploratory/clipper-desktop-http-source-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-source-b/journey.mjs)
