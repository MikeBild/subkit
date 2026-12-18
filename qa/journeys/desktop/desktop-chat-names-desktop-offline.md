# desktop-chat-names-desktop-offline

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The chat says SubKit Desktop is offline  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.  
**When:** The runner stops and its last heartbeat is a day old; the person asks the chat to open amazon.de.  
**Read back through:** Engine journey test (bun run verify journey) with the real desktop runner and the Engine database  
**Status:** spec only, waiting for a harness · PROJ-3: SubKit Desktop offered browser control only after the first allowed website and app control only with both macOS permissions, so the chat said control was unavailable without naming why.

**Then (acceptance criteria):**

1. No device tool is offered.
2. The note names the offline device and the fix.

Harness: [`apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts`](../../../apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts)
