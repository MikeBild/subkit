# solution-route-only-important-event

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Installierte Alert-Lösung ohne Vorschau-Schreibzugriff prüfen und nur Fehler zustellen  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Lösung installieren, Vorschau prüfen und die freigegebene Version mit Warnung und Fehler ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `solution-lifecycle`

**Then (acceptance criteria):**

1. Vorschau und Warnung erzeugen keinen Schreibzugriff. Ein Fehler erzeugt genau eine Dispatch-Nachricht und gibt deren Empfangszeit zurück.

Harness: [`qa/exploratory/solution-lifecycle/journey.mjs`](../../../qa/exploratory/solution-lifecycle/journey.mjs)
