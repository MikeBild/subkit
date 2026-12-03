# reusable-orders-published-recipe-preserves-request-body

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Veröffentlichtes CallStep-Rezept überträgt den Issue-Inhalt  
**Who:** Workflow-Autor  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Stock-Rezept und korrigierte Kontrollvariante mit freigegebenem CLI-Lauf ausführen; Empfängerbytes unabhängig prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `reusable-orders`

**Then (acceptance criteria):**

1. Der veröffentlichte Issue-Aufruf sendet das vorgesehene JSON im Request-Body.

Harness: [`qa/exploratory/reusable-orders/journey.mjs`](../../../qa/exploratory/reusable-orders/journey.mjs)
