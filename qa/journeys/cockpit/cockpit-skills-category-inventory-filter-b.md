# cockpit-skills-category-inventory-filter-b

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Isolate skills by category  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Isolate skills by category  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-skills-inventory-b`

**Then (acceptance criteria):**

1. Selecting a category shows its record and All restores the inventory

Harness: [`qa/exploratory/cockpit-skills-inventory-b/journey.mjs`](../../../qa/exploratory/cockpit-skills-inventory-b/journey.mjs)
