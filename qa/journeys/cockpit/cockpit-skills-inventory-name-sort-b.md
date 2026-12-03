# cockpit-skills-inventory-name-sort-b

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reverse the skill listing by name  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reverse the skill listing by name  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-skills-inventory-b`

**Then (acceptance criteria):**

1. Clicking the Skill header reverses the alphabetical inventory without changing membership

Harness: [`qa/exploratory/cockpit-skills-inventory-b/journey.mjs`](../../../qa/exploratory/cockpit-skills-inventory-b/journey.mjs)
