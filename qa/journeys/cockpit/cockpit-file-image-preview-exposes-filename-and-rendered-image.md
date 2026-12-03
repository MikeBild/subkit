# cockpit-file-image-preview-exposes-filename-and-rendered-image

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The image preview renders the saved image and uses its filename as the alternative text.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate Cockpit file controls and verify content through an independent HTTP identity.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The image preview renders the saved image and uses its filename as the alternative text.

Harness: [`qa/exploratory/cockpit-file-preview/journey.mjs`](../../../qa/exploratory/cockpit-file-preview/journey.mjs)
