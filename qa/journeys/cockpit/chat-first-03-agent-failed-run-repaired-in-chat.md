# chat-first-03-agent-failed-run-repaired-in-chat

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create an agent, let it fail once and repair it from the chat  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Agent goal needs one connector whose fixture fails on the first call.  
**When:** Describe the agent goal, grant the permission from the Inbox, let the first run fail, choose “Im Chat besprechen”, accept the repair and run again.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The agent card shows trigger → agent (goal) → uses → result
2. The permission request appears in the Inbox with a reason and is granted with one click
3. The failed run offers “Im Chat besprechen”, which opens the conversation with the run as context
4. After the repair the next run succeeds and the agent detail shows both runs in the 14-day bars
