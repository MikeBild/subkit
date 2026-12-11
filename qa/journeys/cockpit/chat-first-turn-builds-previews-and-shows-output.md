# chat-first-turn-builds-previews-and-shows-output

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get a working workflow with its real output in the first answer  
**Who:** Workspace member  
**Given:** SubKit Cloud or a fresh SubKit with a live model, signed in to the Cockpit; no weather connector exists yet.  
**When:** Ask in a new chat: “Write me a workflow that shows tomorrow’s weather in Berlin. The day can be chosen, the default is tomorrow.”  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card)

**Then (acceptance criteria):**

1. The first turn asks no question when every missing input has a sensible keyless default
2. The same turn authors the workflow and runs a preview whose output contains tomorrow’s forecast for Berlin
3. The card states the assumptions and each can be changed with one click
4. After a user answers a question, preparation continues in the same turn until a preview with output exists
5. The draft is saved automatically; nothing is turned on or run until the one confirmation on the final-run card, whose main action saves, turns on in production and runs once
