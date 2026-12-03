# cockpit-guide-external-destination-announced-in-accessible-name

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Identify a guide link that opens a separate tab from its accessible name before following it.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Identify a guide link that opens a separate tab from its accessible name before following it.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-accessible-followup`

**Then (acceptance criteria):**

1. A guide’s externally opening link announces the new tab in the accessible name in both supported locales.

Harness: [`qa/exploratory/cockpit-guide-accessible-followup/journey.mjs`](../../../qa/exploratory/cockpit-guide-accessible-followup/journey.mjs)
