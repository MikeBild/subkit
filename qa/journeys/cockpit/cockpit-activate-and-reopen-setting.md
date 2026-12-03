# cockpit-activate-and-reopen-setting

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save an assistant setting and verify that it persists after reload  
**Who:** Workspace administrator  
**Given:** Synthetic workspace on signed release binary with embedded Cockpit, Chromium, isolated services.  
**When:** Change the setting, activate its settings revision and reload Cockpit.  
**Read back through:** Released Cockpit browser UI and public HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach dem Aktivieren der geänderten Revision meldet die Engine für llm.context_1m den Wert true. Nach Neuladen zeigt das Cockpit denselben Wert.
