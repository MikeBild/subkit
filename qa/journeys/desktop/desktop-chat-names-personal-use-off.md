# desktop-chat-names-personal-use-off

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The chat says to turn on personal use when it is off  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.  
**When:** Personal use is switched off in SubKit Desktop; the person asks the chat to open amazon.de.  
**Read back through:** Engine journey test (bun run verify journey) with the real desktop runner and the Engine database  
**Status:** automated · suite `desktop-engine-inprocess`

**Then (acceptance criteria):**

1. No device tool is offered.
2. The note says personal use is off and how to turn it on.

Harness: [`qa/desktop-engine-inprocess/chat-device-status.harness.ts`](../../../qa/desktop-engine-inprocess/chat-device-status.harness.ts)
