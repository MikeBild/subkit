# cockpit-guide-engine-reference-opens-live-reference-separately

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open the live engine reference from the guide footer in its own tab while retaining the guide.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open the live engine reference from the guide footer in its own tab while retaining the guide.  
**Read back through:** Cockpit and Engine HTTP  
**Status:** automated · suite `launcher-cockpit-guide-navigation-b`

**Then (acceptance criteria):**

1. The guide footer opens the live Engine index in a separate tab with its actual API references and leaves the guide tab in place.

Harness: [`qa/exploratory/cockpit-guide-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation-b/journey.mjs)
