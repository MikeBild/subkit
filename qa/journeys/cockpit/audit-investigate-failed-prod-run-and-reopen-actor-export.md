# audit-investigate-failed-prod-run-and-reopen-actor-export

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fehlgeschlagenen Produktionslauf untersuchen und Start-Audit exportieren  
**Who:** Incident-Reviewer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cockpit-Historie auf Incident einschränken, Ursache und Initiator über HTTP und CLI prüfen, den Audit-Eintrag exportieren und über CLI sowie MCP gegenlesen.  
**Read back through:** Cockpit, HTTP, signierte CLI und MCP  
**Status:** automated · suite `audit-incident`

**Then (acceptance criteria):**

1. Der richtige fehlgeschlagene prod-Lauf, seine Ursache und der Startakteur bleiben über Oberflächen eindeutig korrelierbar. Export enthält genau den zugehörigen Auditdatensatz.

Harness: [`qa/exploratory/audit-incident/journey.mjs`](../../../qa/exploratory/audit-incident/journey.mjs)
