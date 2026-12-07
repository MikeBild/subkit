# chat-first-13-report-problem-from-failed-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Report a problem from a failed run inside the chat  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A workflow run failed.  
**When:** Choose “Report a problem” on the error card, check the prefilled card (context, redacted diagnosis, screenshot), send, wait for the support answer and reply with an attachment.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Every error card offers “Report a problem”
2. The support card is prefilled with context, a redacted diagnosis and a screenshot
3. One click sends it and the Inbox shows its status
4. The support answer appears in the conversation and a reply with an attachment is delivered
