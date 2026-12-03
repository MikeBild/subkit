# cockpit-guide-approval-table-preserves-until-revoked-default

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The approval guide gives both finite validity choices and identifies Until revoked as the default.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/first-workflow.en.md:74-78. The approval guide gives both finite validity choices and identifies Until revoked as the default.

Harness: [`qa/exploratory/cockpit-guide-operational-reference/journey.mjs`](../../../qa/exploratory/cockpit-guide-operational-reference/journey.mjs)
