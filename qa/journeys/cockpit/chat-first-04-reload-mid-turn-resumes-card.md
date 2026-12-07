# chat-first-04-reload-mid-turn-resumes-card

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A reload in the middle of a turn resumes the card  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** The list-users request was just sent and the turn is running.  
**When:** Reload the page while the turn is still running, then approve the card.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated, known to fail · suite `chat-first` · F006: the card resumes after the reload, but saving it ends in the stale-review message (reviewWorkflow.stale)

**Then (acceptance criteria):**

1. The reload keeps the conversation URL
2. The open card appears after the reload without sending the message again
3. Approving the card after the reload saves exactly one draft

Harness: [`qa/chat-first/chat-robustness.journey.ts`](../../../qa/chat-first/chat-robustness.journey.ts)
