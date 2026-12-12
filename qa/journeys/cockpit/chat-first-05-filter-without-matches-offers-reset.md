# chat-first-05-filter-without-matches-offers-reset

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from a filter that matches nothing  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Seeded collections as in the main path.  
**When:** Search for a term that matches nothing.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The empty state names the search term and offers a reset
2. The reset restores the full list
3. The “Braucht dich” strip stays visible regardless of the filter
