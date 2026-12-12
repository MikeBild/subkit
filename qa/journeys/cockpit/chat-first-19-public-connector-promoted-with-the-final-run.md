# chat-first-19-public-connector-promoted-with-the-final-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get a new public connector moved to production together with the final run  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Fresh workspace without a weather connector. The request needs a keyless public API that the Open-Meteo template covers.  
**When:** Ask for a workflow that shows tomorrow’s weather in Berlin and confirm the final-run card.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Moving with the approval is on main (#1163); listing it on the card needs #1170

**Then (acceptance criteria):**

1. No card asks to create the connector or to move it to production
2. The final-run card says “Moves 1 public Connector to production” and names the connector
3. After the click the connector exists in production, the run uses it and the audit ties the move to the same approval
