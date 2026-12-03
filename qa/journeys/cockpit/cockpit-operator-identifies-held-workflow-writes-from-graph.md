# cockpit-operator-identifies-held-workflow-writes-from-graph

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Im Laufgraphen erkennen, ob die vorgesehenen Schreibschritte tatsächlich ausgeführt wurden  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Drei Airtable-Schreibschritte ohne Schreibfreigabe starten, den gespeicherten Laufgraphen öffnen und die Markierungen gegen Summary, unabhängiges Empfängerprotokoll und beide Datensätze prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `held-airtable-graph`

**Then (acceptance criteria):**

1. Der Graph kennzeichnet alle drei Schritte als gehalten. Er signalisiert keine abgeschlossenen Schreibschritte, wenn der Lauf keine Wirkung hatte.

Harness: [`qa/airtable/journey.mjs`](../../../qa/airtable/journey.mjs)
