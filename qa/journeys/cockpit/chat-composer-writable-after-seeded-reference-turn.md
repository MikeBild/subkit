# chat-composer-writable-after-seeded-reference-turn

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep writing in a chat that was started with an @ reference  
**Who:** Workspace member  
**Given:** SubKit Cloud or a fresh SubKit with the mock LLM, signed in to the Cockpit as workspace owner. A chat link carries ?prompt=…&references=connector:<id> for an existing connector.  
**When:** Open the link, send the prefilled message, wait until the turn ends, type a follow-up and press Enter.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The first message carries the connector reference exactly once
2. During and after the first turn the message input is never disabled
3. The follow-up is persisted as the next user message and answered by one new turn
