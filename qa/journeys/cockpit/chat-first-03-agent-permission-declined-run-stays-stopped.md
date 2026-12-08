# chat-first-03-agent-permission-declined-run-stays-stopped

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decline an agent's permission and see it stop safely  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Agent created, permission pending in the Inbox.  
**When:** Decline the permission in the Inbox.  
**Read back through:** Cockpit, audit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. No execution starts after the decline
2. The agent detail names the missing permission and offers a way to grant it later
3. The audit trail records the decline
