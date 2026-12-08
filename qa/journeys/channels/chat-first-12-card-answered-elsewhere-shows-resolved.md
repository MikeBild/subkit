# chat-first-12-card-answered-elsewhere-shows-resolved

Messaging channels journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A card already decided in the Cockpit cannot be decided again in a channel  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** The approval card was decided in the Cockpit.  
**When:** Press the button in the Slack message.  
**Read back through:** Chat SDK test utilities and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The channel message shows who decided and when
2. No second effect is applied
