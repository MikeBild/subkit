# chat-composer-writable-when-seeded-reference-cannot-load

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Write in a chat whose @ reference cannot be loaded  
**Who:** Workspace member  
**Given:** SubKit Cloud or a fresh SubKit with the mock LLM, signed in to the Cockpit as workspace owner. A chat link references a connector id that the user cannot read or that was deleted.  
**When:** Open the link and type a message.  
**Read back through:** Cockpit and browser network  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The message input is enabled within 2 seconds of opening the link
2. Typed text appears in the input
3. A retry for the reference is offered and nothing is sent without the user pressing Enter
