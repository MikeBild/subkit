# chat-first-13-desktop-tray-report-problem

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Report a problem from the tray  
**Who:** Desktop user signed in to a workspace  
**Given:** Signed desktop build.  
**When:** Choose “Report a problem” in the tray, describe the problem and send.  
**Read back through:** Desktop and independent HTTP readback  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The tray entry opens a support request in the chat
2. The report carries client_kind desktop and is filed once

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
