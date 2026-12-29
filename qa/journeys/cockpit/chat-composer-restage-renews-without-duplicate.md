# chat-composer-restage-renews-without-duplicate

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Renew a restaged file without a duplicate  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Stage a file that has already been claimed again, and then once more.  
**Read back through:** Cockpit and the public HTTP read  
**Status:** automated · suite `launcher-qa14511-cockpit`

**Then (acceptance criteria):**

1. The pending file stays unique (no duplicate pending entry) and its expiry is extended.

Harness: [`qa/cockpit/qa14511/journey.mjs`](../../../qa/cockpit/qa14511/journey.mjs)
