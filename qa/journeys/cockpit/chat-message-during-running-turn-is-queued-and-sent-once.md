# chat-message-during-running-turn-is-queued-and-sent-once

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Send a message while SubKit is still answering  
**Who:** Workspace member  
**Given:** SubKit Cloud or a fresh SubKit with the mock LLM, signed in to the Cockpit as workspace owner. A conversation with a turn that is still running.  
**When:** Type a message during the running turn and press Enter; wait for the turn to end.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The input is never disabled while the turn runs
2. The waiting message is visible as queued until the turn ends
3. It is persisted exactly once and appears after the answer of the running turn
