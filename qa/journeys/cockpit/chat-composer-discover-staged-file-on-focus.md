# chat-composer-discover-staged-file-on-focus

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** See a newly staged file when the chat gets the focus again  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Stage a file for the open chat and focus the browser again.  
**Read back through:** Cockpit and public HTTP read  
**Status:** automated · suite `launcher-qa14510-cockpit`

**Then (acceptance criteria):**

1. The composer offers the new entry and the file stays readable independently.

Harness: [`qa/cockpit/qa14510/journey.mjs`](../../../qa/cockpit/qa14510/journey.mjs)
