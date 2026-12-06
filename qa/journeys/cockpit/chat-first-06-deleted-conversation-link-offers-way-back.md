# chat-first-06-deleted-conversation-link-offers-way-back

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open a link to a conversation that no longer exists  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A conversation was deleted after its link was copied.  
**When:** Open the copied link.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The page names that the conversation is gone
2. A button leads back to the list or a new conversation
