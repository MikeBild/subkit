# cockpit-activate-and-reopen-setting

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save an assistant setting and verify that it persists after reload  
**Who:** Workspace administrator  
**Given:** Synthetic workspace on signed release binary with embedded Cockpit, Chromium, isolated services.  
**When:** Change the setting, activate its settings revision and reload Cockpit.  
**Read back through:** Released Cockpit browser UI and public HTTP readback  
**Status:** automated · suite `launcher-qa14526-cockpit`

**Then (acceptance criteria):**

1. After the changed revision is activated, the Engine reports the value true for llm.context_1m. After a reload, the Cockpit shows the same value.

Harness: [`qa/cockpit/qa14526/journey.mjs`](../../../qa/cockpit/qa14526/journey.mjs)
