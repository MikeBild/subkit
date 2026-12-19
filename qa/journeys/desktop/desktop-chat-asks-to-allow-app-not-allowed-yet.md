# desktop-chat-asks-to-allow-app-not-allowed-yet

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A chat step on an app that is not allowed yet makes SubKit Desktop ask the person  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.  
**When:** With both permissions granted, the chat reads the window of Numbers, which is not in the allowed apps.  
**Read back through:** Engine journey test (bun run verify journey) with the real desktop runner and the Engine database  
**Status:** spec only, waiting for a harness · PROJ-3: SubKit Desktop offered browser control only after the first allowed website and app control only with both macOS permissions, so the chat said control was unavailable without naming why.

**Then (acceptance criteria):**

1. The step result says the person was asked and the step can be retried.
2. The desktop app receives ask_app for the app.

Harness: [`apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts`](../../../apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts)
