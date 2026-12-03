# cockpit-settings-history-restores-previous-area-and-forward-panel

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use browser Back and Forward between settings areas and restore the corresponding visible panel.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use browser Back and Forward between settings areas and restore the corresponding visible panel.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-settings-navigation-b`

**Then (acceptance criteria):**

1. The URL and rendered panel follow browser Back and Forward between distinct Settings areas.

Harness: [`qa/exploratory/cockpit-settings-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-settings-navigation-b/journey.mjs)
