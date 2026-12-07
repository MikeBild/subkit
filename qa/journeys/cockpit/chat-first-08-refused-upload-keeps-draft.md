# chat-first-08-refused-upload-keeps-draft

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from a refused upload  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A file larger than the allowed size.  
**When:** Attach the file in the composer.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The message names the size limit
2. The typed message stays in the composer
3. No file is stored
