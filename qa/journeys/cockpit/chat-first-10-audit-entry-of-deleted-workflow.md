# chat-first-10-audit-entry-of-deleted-workflow

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read an audit entry whose workflow was deleted  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** The workflow from journey chat-first-01 was deleted.  
**When:** Open its approval entry.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The details remain readable
2. The workflow link is replaced by a “deleted” marker
