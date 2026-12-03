# warehouse-ingest-fulfillment-manifest-and-assign-lanes

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Lieferaufträge den richtigen Verladestellen zuordnen  
**Who:** Auszahlungsprüfung, Lagerdisposition und Lohnprüfung  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zulieferer-CSV anhand der ursprünglichen Auftragsnummern zuordnen und das gespeicherte Manifest mit dem unabhängigen Fracht-Parser öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `business-data-batch`

**Then (acceptance criteria):**

1. Führende Nullen, Zuordnungen und vollständige zitierte Anweisungen bleiben im Manifest erhalten.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
