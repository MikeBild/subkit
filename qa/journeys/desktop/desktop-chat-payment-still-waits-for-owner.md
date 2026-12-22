# desktop-chat-payment-still-waits-for-owner

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A payment step in the chat still waits for the person's security code  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** The Engine of the release pin runs from the subject's assets on its own PostgreSQL with a scripted OpenAI-compatible model endpoint; the real SubKit Desktop runner bundle from the subject's assets (subkit-desktop-runner.cjs) runs as a desktop device of the person with personal use on, the shop allowed and a fake agent-browser tool that shows a synthetic checkout page; the person's card is in their vault.  
**When:** The chat reaches the payment step of a shop with browser_pay.  
**Read back through:** Black-box launcher suite: Engine HTTP API, the scripted model endpoint's recorded requests, the fake browser tool's call log and SQL on the Engine database  
**Status:** automated · suite `launcher-qa14476-desktop-chat`

**Then (acceptance criteria):**

1. browser_pay waits for the owner's security code.

Harness: [`qa/desktop-chat-blackbox/cases.mjs`](../../../qa/desktop-chat-blackbox/cases.mjs)
