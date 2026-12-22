# desktop-chat-offers-browser-with-no-allowed-website

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The chat can use the browser on the person's Mac although no website was allowed  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.  
**When:** The desktop signs in, enrolls its runner with personal use on and no allowed website; the person asks the chat to compare offers.  
**Read back through:** Engine journey test (bun run verify journey) with the real desktop runner and the Engine database  
**Status:** automated · suite `desktop-engine-inprocess`

**Then (acceptance criteria):**

1. The device reports browser for personal use with zero allowed websites.
2. The chat turn offers browser_open.

Harness: [`qa/desktop-engine-inprocess/chat-device-status.harness.ts`](../../../qa/desktop-engine-inprocess/chat-device-status.harness.ts)
