# cockpit-connector-restore-rejected-credential-on-approved-revision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abgewiesene Verbindungsanmeldung zurücksetzen und freigegebenen Workflow wiederherstellen  
**Who:** Workflow-Operator  
**Given:** Zwei Umgebungen in einem isolierten Workspace mit Loopback-Provider. Prod blieb unverändert und dient als Kontrolle.  
**When:** Verbindungsanmeldung in Test ersetzen, Ablehnung beobachten und die vorige Anmeldung in frischer Cockpit-Sitzung wiederherstellen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach Wiederherstellen läuft der ursprüngliche freigegebene Workflow wieder erfolgreich. Die unbeteiligte Umgebung behält ihre Anmeldung und Version.

Harness: [`qa/exploratory/credential-rollback/journey.mjs`](../../../qa/exploratory/credential-rollback/journey.mjs)
