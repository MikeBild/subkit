# workspace-admin-saves-generated-text-language-without-changing-member-ui-language

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save German as the workspace text default while a member keeps an English Cockpit interface  
**Who:** Workspace administrator  
**Given:** Signed official v12.1.6 Engine image on managed Linux, disposable Compose services, synthetic administrator and member, separate user credentials and fresh English browser context. No generated content was authored.  
**When:** Select Deutsch in released Workspace Settings, save, then open Profile in an independent invited member’s English browser session.  
**Read back through:** Signed v12.1.6 Cockpit in Chromium and a separate member session’s authenticated HTTP bootstrap  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The administrator can save workspace language de. The separate member reads that saved setting and still sees an English interface.

Harness: [`qa/exploratory/workspace-language/journey.mjs`](../../../qa/exploratory/workspace-language/journey.mjs)
