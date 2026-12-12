# chat-first-09-role-without-capability-refused

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A role assignment without the capability is refused  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A model without the capability a role needs.  
**When:** Assign it to the role over the API.  
**Read back through:** Independent HTTP readback  
**Status:** spec only, waiting for a harness · F091/F092: waits for the capability check (plan phase A)

**Then (acceptance criteria):**

1. The answer is 422 with code ai_role_capability_missing
2. The role keeps its previous model
