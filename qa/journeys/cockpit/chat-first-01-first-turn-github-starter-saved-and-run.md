# chat-first-01-first-turn-github-starter-saved-and-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get a running workflow from the first chat turn  
**Who:** New user on a fresh workspace  
**Given:** Fresh workspace, chat opens on the empty state with three starter cards.  
**When:** Pick the GitHub starter (“without login”), review the card with probe result and choose “Save and turn on”.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The composer has focus when the chat opens and the empty state shows “Was soll SubKit erledigen?” with three starter cards
2. The first turn ends with exactly one card showing assumptions, the flow chain, the probe result as a table and “Save only” / “Save and turn on” / “Describe differently”
3. “Save and turn on” is the only click needed: the workflow is saved, active and has a live authority (no modal, no second confirmation)
4. The workflow tile in Workflows shows the icon chain and the 14-day bars
5. The first run appears in the Inbox and on the workflow detail
