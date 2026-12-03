# workflow-review-ignores-personal-production-default

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Neue Workflow-Prüfung in der persönlichen Umgebung beginnen  
**Who:** Workspace-Administrator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Als Mitglied mit persönlicher Vorgabe Production zwei neue Entwürfe öffnen und API-Vorschauen für beide Umgebungen prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `first-time-settings`

**Then (acceptance criteria):**

1. Bei zwei zulässigen Umgebungen startet die Prüfung in der persönlich gespeicherten Umgebung Production.

Harness: [`qa/exploratory/first-time-settings/journey.mjs`](../../../qa/exploratory/first-time-settings/journey.mjs)
