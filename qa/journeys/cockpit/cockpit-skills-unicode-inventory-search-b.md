# cockpit-skills-unicode-inventory-search-b

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a skill by non-ASCII text in its body  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find a skill by non-ASCII text in its body  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-skills-inventory-b`

**Then (acceptance criteria):**

1. A non-ASCII phrase from a skill body finds only the matching skill

Harness: [`qa/exploratory/cockpit-skills-inventory-b/journey.mjs`](../../../qa/exploratory/cockpit-skills-inventory-b/journey.mjs)
