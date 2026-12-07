# chat-first-12-same-approval-card-in-slack-and-telegram

Messaging channels journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decide the same approval card in a messaging channel  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Slack and Telegram adapters wired to the Chat SDK test utilities.  
**When:** Trigger an approval and decide it in Slack; repeat with Telegram.  
**Read back through:** Chat SDK test utilities and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The channel card shows the same title, effect and choices as the Cockpit card
2. A decision in the channel fulfils the card on the server exactly once
3. The documented fallback renders when the channel lacks interactive elements
