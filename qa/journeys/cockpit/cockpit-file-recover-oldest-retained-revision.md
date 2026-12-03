# cockpit-file-recover-oldest-retained-revision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover the oldest retained dispatch handbook after the original ages out  
**Who:** File curator and independent workspace member  
**Given:** One synthetic file, two accounts in an isolated signed Linux release; the expired version was checked by Cockpit list omission.  
**When:** Make 21 ordinary replacements of one handbook, inspect the exact version list at the retention boundary, preview v2 and restore it.  
**Read back through:** Cockpit Files → Versions and independent member HTTP content readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A curator can recover the oldest retained dispatch handbook after the first revision ages out, while members can continue reading the current handbook.

Harness: [`qa/exploratory/cockpit-file-history/retention.mjs`](../../../qa/exploratory/cockpit-file-history/retention.mjs)
