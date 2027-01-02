# chat-member-finds-task-run-only-via-task

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open the task's run conversation and keep it out of the normal chat history  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Open the task's run conversation and keep it out of the normal chat history.  
**Read back through:** Cockpit Chat and Tasks, HTTP task and conversation readback  
**Status:** automated · suite `launcher-qa14525-cockpit`

**Then (acceptance criteria):**

1. The owner's normal Cockpit chat list includes the ordinary control conversation and excludes the task run conversation. The Runs tab still opens that exact task run conversation.

Harness: [`qa/cockpit/qa14525/journey.mjs`](../../../qa/cockpit/qa14525/journey.mjs)
