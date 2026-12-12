# cockpit-guide-reopen-filtered-index-from-shared-address

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a copied search URL in a fresh browser context and restore the same search field and matching rows.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reopen a copied search URL in a fresh browser context and restore the same search field and matching rows.  
**Read back through:** Cockpit and Engine HTTP  
**Status:** automated · suite `launcher-cockpit-guide-navigation-b`

**Then (acceptance criteria):**

1. Opening the filtered Cockpit documentation address in a fresh context restores both the query and the same results.

Harness: [`qa/exploratory/cockpit-guide-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation-b/journey.mjs)
