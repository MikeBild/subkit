# chat-typed-yes-keeps-action-card-open-without-saving

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A typed “yes” confirms the one open final-run card  
**Who:** Workspace member  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness · [#635](https://github.com/MikeBild/subkit/issues/635)

**Then (acceptance criteria):**

1. With exactly one open final-run card, a typed “yes” confirms it: saved, turned on and one run
2. A typed “only save” saves without turning it on or starting a run
3. With several open cards, SubKit asks once which one is meant and saves nothing
