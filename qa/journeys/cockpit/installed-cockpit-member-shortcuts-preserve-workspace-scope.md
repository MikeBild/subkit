# installed-cockpit-member-shortcuts-preserve-workspace-scope

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Chat, Aufgaben und Inbox über Web-App-Verknüpfungen öffnen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Deklarierte Verknüpfungen als Mitglied öffnen und Workspace und Identität unabhängig abfragen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `installed-cockpit-positive`

**Then (acceptance criteria):**

1. Alle drei Ziele öffnen die beabsichtigte Ansicht im ursprünglichen Workspace unter derselben Mitgliedsidentität.

Harness: [`qa/exploratory/installed-cockpit-positive/journey.mjs`](../../../qa/exploratory/installed-cockpit-positive/journey.mjs)
