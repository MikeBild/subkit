# chat-mcp-declines-task-save-and-retries-with-new-approval

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decline an assistant's request to save a task and allow the save only after a new approval  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Decline an assistant's request to save a task, and allow the save only after a new approval.  
**Read back through:** HTTP MCP authoring, Cockpit approval page and independent task API  
**Status:** automated · suite `launcher-qa14516-cockpit`

**Then (acceptance criteria):**

1. Decline prevents an assistant's pending save_task request from storing any task. A fresh request and browser Allow once permit one task to be stored, with no run started.

Harness: [`qa/cockpit/qa14516/journey.mjs`](../../../qa/cockpit/qa14516/journey.mjs)
