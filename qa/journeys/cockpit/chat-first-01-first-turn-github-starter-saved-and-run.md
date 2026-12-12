# chat-first-01-first-turn-github-starter-saved-and-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get a running workflow from the first chat turn  
**Who:** New user on a fresh workspace  
**Given:** Fresh workspace, chat opens on the empty state with three starter cards.  
**When:** Pick the GitHub starter (“without login”), review the final-run card with the probe result and click “Save and run now”.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card)

**Then (acceptance criteria):**

1. The composer has focus when the chat opens and the empty state shows “Was soll SubKit erledigen?” with three starter cards
2. The first turn ends with exactly one final-run card showing assumptions, the flow chain, the probe result as a table, the effects, “Save and run now” as the main action and “Only save”
3. “Save and run now” is the only interaction (count = 1): the workflow is saved, active in production with an authority valid until revoked and has exactly one execution; no modal and no second confirmation
4. The chat continues by itself with a result card that shows the output of the run
5. The workflow tile in Workflows shows the icon chain and the 14-day bars
6. The first run appears in the Inbox and on the workflow detail
