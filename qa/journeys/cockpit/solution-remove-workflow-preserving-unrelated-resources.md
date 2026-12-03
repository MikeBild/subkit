# solution-remove-workflow-preserving-unrelated-resources

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Installierten Alert-Workflow gezielt entfernen  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Den durch die Lösung installierten Workflow per CLI löschen und alle drei Ressourcen separat abrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `solution-lifecycle`

**Then (acceptance criteria):**

1. Der Workflow ist gelöscht. Der fremde Entwurf und der separat konfigurierte Connector bleiben mit ihren ursprünglichen IDs erhalten.

Harness: [`qa/exploratory/solution-lifecycle/journey.mjs`](../../../qa/exploratory/solution-lifecycle/journey.mjs)
