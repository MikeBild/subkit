# chat-composer-reject-stale-selection-atomically

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse an outdated selection completely and correct it  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Claim a valid ID and a removed ID together, then repeat with only the valid ID.  
**Read back through:** Cockpit and public HTTP read  
**Status:** automated · suite `launcher-qa14510-cockpit`

**Then (acceptance criteria):**

1. The first claim has no partial effect; the corrected selection attaches exactly one file.

Harness: [`qa/cockpit/qa14510/journey.mjs`](../../../qa/cockpit/qa14510/journey.mjs)
