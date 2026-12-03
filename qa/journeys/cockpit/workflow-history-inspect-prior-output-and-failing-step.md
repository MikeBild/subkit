# workflow-history-inspect-prior-output-and-failing-step

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Teilergebnis einer fehlgeschlagenen Ausführung prüfen  
**Who:** Workflow-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ersten erfolgreichen und nachfolgenden fehlgeschlagenen Code-Schritt derselben Ausführung öffnen.  
**Read back through:** Cockpit, HTTP und Release-CLI  
**Status:** automated · suite `workflow-history`

**Then (acceptance criteria):**

1. Beide Schritte zeigen ihre eigenen Ergebnisse, einschließlich der vor dem Fehler erzeugten Daten.

Harness: [`qa/exploratory/workflow-history/cases.mjs`](../../../qa/exploratory/workflow-history/cases.mjs)
