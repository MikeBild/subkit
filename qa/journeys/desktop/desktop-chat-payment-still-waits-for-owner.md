# desktop-chat-payment-still-waits-for-owner

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A payment step in the chat still waits for the person's security code  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.  
**When:** The chat reaches the payment step of a shop with browser_pay.  
**Read back through:** Engine journey test (bun run verify journey) with the real desktop runner and the Engine database  
**Status:** spec only, waiting for a harness · PROJ-3: SubKit Desktop offered browser control only after the first allowed website and app control only with both macOS permissions, so the chat said control was unavailable without naming why.

**Then (acceptance criteria):**

1. browser_pay waits for the owner's security code.

Harness: [`apps/engine/src/conversations/tools/device-tools/vault-tools.integration.test.ts`](../../../apps/engine/src/conversations/tools/device-tools/vault-tools.integration.test.ts)
