# chat-reauth-card-is-the-only-sign-in-link

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconnect a connector from the chat with one clear action  
**Who:** Workspace member  
**Given:** SubKit Cloud or a fresh SubKit with the mock LLM, signed in to the Cockpit as workspace owner. A connector marked as needing sign-in again.  
**When:** Ask the chat to fix the connector.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Exactly one sign-in card per request for a connector
2. No assistant text in the same turn repeats the sign-in URL
3. An expired card offers “Request new link” and the new card replaces the old one in place
4. After the sign-in completes, the chat continues by itself without a typed message
