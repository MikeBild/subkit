# cockpit-skills-status-inventory-group-b

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Group records by lifecycle status  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Group records by lifecycle status  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-skills-inventory-b`

**Then (acceptance criteria):**

1. Grouping by Status separates active and draft records under their corresponding headings

Harness: [`qa/exploratory/cockpit-skills-inventory-b/journey.mjs`](../../../qa/exploratory/cockpit-skills-inventory-b/journey.mjs)
