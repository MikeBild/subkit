# cockpit-read-only-workflow-handoff

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open a handed-off workflow with read-only controls  
**Who:** Read-only workspace member  
**Given:** Synthetic workflow on a digest-pinned release stack.  
**When:** Sign in separately as a workflow:read member and open the author’s workflow.  
**Read back through:** Released Cockpit in Chromium  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Das separat angemeldete Mitglied mit Leserecht kann den Workflow des Autors öffnen. Die Ansicht bietet keine Bearbeitungssteuerung an.
