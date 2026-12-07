# chat-first-11-tray-capture-offline-queued

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Capture while the engine is unreachable  
**Who:** Desktop user signed in to a workspace  
**Given:** Signed desktop build, engine stopped.  
**When:** Capture from the tray.  
**Read back through:** Desktop and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The tray shows the waiting capture
2. After reconnecting the capture is delivered exactly once
