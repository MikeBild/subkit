# chat-first-20-task-question-answered-in-source-chat

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Answer the question of a task without leaving the chat that created it  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Signed in to the Cockpit; a chat saved the task “Delivery route”.  
**When:** Start the task, keep the source chat open and choose a route in the card with the keyboard.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `chat-first`

**Then (acceptance criteria):**

1. The chat that created the task shows its chip and, while the run waits, the open question with every option
2. Choosing an option with the keyboard closes the card and the same run leaves the question state
3. The person stays in the source chat and exactly one run exists

Harness: [`qa/chat-first/task-question.journey.ts`](../../../qa/chat-first/task-question.journey.ts)
