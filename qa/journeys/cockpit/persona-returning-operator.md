# persona-returning-operator

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover the correct saved draft after starting a fresh browser session  
**Who:** Returning workspace operator  
**Given:** Isolated synthetic release workspace. The setup supplies an existing draft or execution; the user's lookup is performed through public product interfaces.  
**When:** Sign in afresh, open Workflows and select All; look for the saved draft by name and verify its stored revision.  
**Read back through:** Released Cockpit UI and authenticated draft read API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Cockpit shows the workflow persisted by the engine. The engine does not substitute a different saved version.

Harness: [`qa/personas/journeys.mjs`](../../../qa/personas/journeys.mjs)
