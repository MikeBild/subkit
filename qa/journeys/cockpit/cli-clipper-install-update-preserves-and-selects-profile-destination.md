# cli-clipper-install-update-preserves-and-selects-profile-destination

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the destination on a Clipper update and configure new installations deliberately  
**Who:** CLI user  
**Given:** Signed CLI and Clipper ZIP in an isolated Linux profile. Chromium blocked the extension by policy; sign-in, browser capture and inbox handoff remained blocked.  
**When:** Install the Clipper via the CLI, switch the CLI profile, update the existing installation and check a new and an explicitly addressed installation.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `launcher-qa14525-cockpit`

**Then (acceptance criteria):**

1. The existing installation keeps its address. A new installation uses the active profile or the explicit destination, without changing other installations.

Harness: [`qa/cockpit/qa14525/journey.mjs`](../../../qa/cockpit/qa14525/journey.mjs)
