# chat-first-04-typed-yes-answers-open-card

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Confirm the one open final-run card by typing “ja”  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A fresh tickets setup sample was previewed successfully and has exactly one final-run card.  
**When:** Type “ja” in the composer while the card is open.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `chat-first`

**Then (acceptance criteria):**

1. A typed “ja” confirms the one open final-run card
2. The setup-sample workflow is active, exactly one production run starts and no approval stays pending
3. The originally opened final-run card shows the typed “ja” confirmation; the chat shows the successful single run and offers no further decision

Harness: [`qa/chat-first/chat-robustness.journey.ts`](../../../qa/chat-first/chat-robustness.journey.ts)
