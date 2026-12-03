# cockpit-side-history-open-exact-audit-and-return-to-object

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Objektverlauf zur passenden Audit-Zeile öffnen und zum selben Objekt zurückkehren  
**Who:** Cockpit-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Production-History öffnen, zum vollständigen Audit wechseln und nach Auswahl des neuesten Ereignisses zurückkehren.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-object-context`

**Then (acceptance criteria):**

1. Kontext und genaue Ereignis-ID bleiben erhalten. Zurück stellt dasselbe Objekt und die History-Ansicht wieder her.

Harness: [`qa/exploratory/cockpit-object-context/journey.mjs`](../../../qa/exploratory/cockpit-object-context/journey.mjs)
