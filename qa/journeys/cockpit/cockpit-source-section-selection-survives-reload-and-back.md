# cockpit-source-section-selection-survives-reload-and-back

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open one of several source sections, reload its link and return to the section list.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open one of several source sections, reload its link and return to the section list.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-source-controls-b`

**Then (acceptance criteria):**

1. Opening a section sets a reloadable selection and All sections returns to both original choices.

Harness: [`qa/exploratory/cockpit-source-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-source-controls-b/journey.mjs)
