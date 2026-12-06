# chat-first-06-conversations-list-switch-pin-share

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Manage conversations  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Several conversations of different age, one shared by a teammate.  
**When:** Switch between conversations, pin one, hide and show one, share one with the team, open details with “Verwandt”, search.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Switching keeps each conversation's scroll position and draft
2. Pin, hide/show and share change state on the server
3. The details panel shows Erstellt, Zum Fortsetzen, Bezieht sich auf, Herkunft and Verwandt
4. Search finds a conversation by title and content
