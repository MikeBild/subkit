# chat-first-05-many-items-search-filter-group-bulk

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Work through large collections  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** 40 workflows, 16 agents and 20 Inbox items seeded over the HTTP API.  
**When:** Search, filter with chips, group, switch list and tiles, run a bulk action in the Inbox, open an item and go back.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Filter chips show counts that match the seeded data
2. Groups collapse and show “+ n” for the rest
3. The list/tiles toggle keeps the selection and filter
4. The bulk action “Erledigt” changes exactly the selected Inbox items
5. Browser Back restores search, filter and grouping from the URL
