# chat-first-draft-saved-automatically-before-final-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get the workflow draft saved automatically while nothing turns on or runs before the final-run card  
**Who:** Workspace member  
**Given:** Fresh SubKit with the built-in mock LLM, signed in to the Cockpit; the ask-before-writing setting is off.  
**When:** Ask the chat for a workflow and wait for the final-run card without clicking anything.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Draft auto-save is on main (owner decision 2026-12-07, A); the final-run card needs #1170

**Then (acceptance criteria):**

1. The draft appears in Workflows as an inactive version before any click
2. No execution exists and the workflow is not turned on before the final-run card is confirmed
3. No separate draft-save card appears; the final-run card is the only open card

Harness: [`qa/exploratory/slack-chat/chat-typed-approval.mjs`](../../../qa/exploratory/slack-chat/chat-typed-approval.mjs)
