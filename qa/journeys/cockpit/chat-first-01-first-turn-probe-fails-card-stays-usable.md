# chat-first-01-first-turn-probe-fails-card-stays-usable

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover when the probe of the first turn fails  
**Who:** New user on a fresh workspace  
**Given:** The starter's probe endpoint answers 500.  
**When:** Pick the GitHub starter and wait for the card.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card)

**Then (acceptance criteria):**

1. The card names the failed probe step and the reason, never a raw stack or JSON
2. “Save and run now” is unavailable while the probe failed; “Describe differently” and “Report a problem” stay usable
3. No workflow, version, authority or execution is created
