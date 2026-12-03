# chat-mcp-declines-task-save-and-retries-with-new-approval

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Speichern einer Assistenten-Aufgabe ablehnen und nur nach neuer Freigabe zulassen  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Speichern einer Assistenten-Aufgabe ablehnen und nur nach neuer Freigabe zulassen  
**Read back through:** HTTP MCP authoring, Cockpit approval page and independent task API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Decline prevents an assistant's pending save_task request from storing any task. A fresh request and browser Allow once permit one task to be stored, with no run started.

Harness: [`qa/chat-package23/r5.mjs`](../../../qa/chat-package23/r5.mjs)
