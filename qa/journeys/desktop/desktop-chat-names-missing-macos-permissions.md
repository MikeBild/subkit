# desktop-chat-names-missing-macos-permissions

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The chat names the missing macOS permissions instead of saying app use is unavailable  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.  
**When:** The runner reports Accessibility and Screen Recording as missing; the person asks the chat to read a window of Numbers.  
**Read back through:** Engine journey test (bun run verify journey) with the real desktop runner and the Engine database  
**Status:** automated · suite `desktop-engine-inprocess`

**Then (acceptance criteria):**

1. No computer tool is offered while the permissions are missing.
2. The device status note names Accessibility and Screen Recording.

Harness: [`qa/desktop-engine-inprocess/chat-device-status.harness.ts`](../../../qa/desktop-engine-inprocess/chat-device-status.harness.ts)
