# cockpit-reopen-workflow-after-runtime-outage

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover access to a saved workflow after a runtime outage  
**Who:** Workflow operator  
**Given:** Synthetic workflow on a digest-pinned release stack.  
**When:** Restore the engine and, in a separate scenario, PostgreSQL; reopen the workflow in Cockpit.  
**Read back through:** Released Cockpit in Chromium  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach dem Engine-Neustart meldet der Dienst Bereitschaft und der gespeicherte Workflow-Pfad ist wieder sichtbar. Nach Wiederherstellung der Datenbank wechselt die Bereitschaft von HTTP 503 auf 200 und das Cockpit kann den Workflow wieder öffnen.
