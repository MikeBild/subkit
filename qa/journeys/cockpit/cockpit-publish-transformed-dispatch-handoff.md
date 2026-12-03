# cockpit-publish-transformed-dispatch-handoff

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Transformierte Einsatzübergabe im gespeicherten Lauf veröffentlichen  
**Who:** Workflow-Autor und getrennt angemeldeter Leser  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gespeicherten Workflow freigeben und transformiertes Markdown per HTTP und frischer Lesersitzung erneut öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `published-run-results`

**Then (acceptance criteria):**

1. Der Lauf speichert die deklarierte 96-Byte-Übergabe unverändert und zeigt ihre Überschrift im Cockpit.

Harness: [`qa/exploratory/published-run-results/journey.mjs`](../../../qa/exploratory/published-run-results/journey.mjs)
