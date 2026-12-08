# chat-first-15-typed-yes-with-two-final-run-cards-asks-once

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Type yes while two final-run cards are open and get asked once which one  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Two creations in the same conversation, each with an open final-run card.  
**When:** Type “ja”, then pick the second workflow in the choice SubKit shows.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card)

**Then (acceptance criteria):**

1. The typed “ja” confirms neither card, and SubKit shows one choice card that lists both workflows
2. Before the pick no authority and no execution exist for either workflow
3. After the pick only the chosen workflow is active with one execution and approval_source typed; the other final-run card stays open
