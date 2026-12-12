# cockpit-skills-inventory-column-toggle-b

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Hide and restore the scope table column  
**Who:** Knowledge maintainer  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Hide and restore the scope table column  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-skills-inventory-b` · Historical signed v14.9.2-only coverage, excluded from current-product selection by owner decision in #1355. Current Skills design is owned by #1356; historical name sorting by #1354.

**Then (acceptance criteria):**

1. Turning Used in off removes its header and cells and turning it on restores them

Harness: [`qa/exploratory/cockpit-skills-inventory-b/journey.mjs`](../../../qa/exploratory/cockpit-skills-inventory-b/journey.mjs)
