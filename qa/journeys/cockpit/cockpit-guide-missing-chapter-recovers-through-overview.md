# cockpit-guide-missing-chapter-recovers-through-overview

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open an unknown chapter and use Cockpit’s recovery action to return to Overview and reopen a valid guide.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open an unknown chapter and use Cockpit’s recovery action to return to Overview and reopen a valid guide.  
**Read back through:** Cockpit and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unknown chapter shows Cockpit’s recovery page. Its action returns to Overview, where the reader can reopen a known guide.

Harness: [`qa/exploratory/cockpit-guide-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation-b/journey.mjs)
