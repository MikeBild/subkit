# cockpit-skills-inventory-reopen-detail-b

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open a skill row and reopen its detail URL  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open a skill row and reopen its detail URL  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-skills-inventory-b`

**Then (acceptance criteria):**

1. Opening a skill row and directly reopening its URL show the same persisted skill

Harness: [`qa/exploratory/cockpit-skills-inventory-b/journey.mjs`](../../../qa/exploratory/cockpit-skills-inventory-b/journey.mjs)
