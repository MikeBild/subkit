# chat-first-turn-builds-agent-and-shows-first-result

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get a working agent with its first result in the first answer  
**Who:** Workspace member  
**Given:** SubKit Cloud or a fresh SubKit with a live model and AI access, signed in to the Cockpit.  
**When:** Ask in a new chat: “Every morning, summarize the open GitHub issues of a public repository for me.”  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card)

**Then (acceptance criteria):**

1. The first turn asks no question when every missing input has a sensible default
2. The same turn prepares the agent with goal, schedule and the workflows it needs and checks AI access
3. A first trial runs and its real output is shown on the card
4. After a user answers a question, preparation continues in the same turn until a trial result exists
5. Saving, switching on in production and the scheduled starts are confirmed once on the final-run card; nothing is active without that confirmation
