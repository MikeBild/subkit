# cockpit-skills-inventory-name-sort-b

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reverse the skill listing by name  
**Who:** Knowledge maintainer  
**Given:** Signed release v14.9.2 only, verified by qa/release.py, with an isolated Docker Compose database. Historical coverage, excluded from current main and current release QA.  
**When:** Reverse the skill listing by name  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-skills-name-sort-v14-9-2` · Historical v14.9.2 interaction only. Collection replaced the sortable table in 66e7e17fd (v14.10.0). Owner decision on #1354: published Main.dc.html has a plain-text Skill header; #1356 owns the current table and 14-day usage. This case is not evidence of current-product correctness or visual conformance.

**Then (acceptance criteria):**

1. Clicking the Skill header reverses the alphabetical inventory without changing membership

Harness: [`qa/exploratory/cockpit-skills-inventory-b/journey.mjs`](../../../qa/exploratory/cockpit-skills-inventory-b/journey.mjs)
