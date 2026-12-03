# workflow-history-attribute-local-transform-failure

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Lokalen Code-Fehler im Lauf korrekt einordnen  
**Who:** Workflow-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Fehlerzusammenfassung eines lokalen Transform-Schritts mit öffentlichem Schrittobjekt vergleichen.  
**Read back through:** Cockpit, HTTP und Release-CLI  
**Status:** automated · suite `workflow-history`

**Then (acceptance criteria):**

1. Die Benutzeroberfläche ordnet die Ausnahme dem lokalen Code-Schritt zu.

Harness: [`qa/exploratory/workflow-history/cases.mjs`](../../../qa/exploratory/workflow-history/cases.mjs)
