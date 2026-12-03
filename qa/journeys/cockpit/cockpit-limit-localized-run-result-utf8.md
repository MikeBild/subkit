# cockpit-limit-localized-run-result-utf8

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Lokalisiertes Markdown-Laufergebnis auf 64 KiB begrenzen  
**Who:** Workflow-Autor und getrennt angemeldeter Leser  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Langen Unicode-Bericht im freigegebenen Workflow erzeugen, als Leser öffnen und gespeicherte UTF-8-Bytes messen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `published-run-results`

**Then (acceptance criteria):**

1. Der gespeicherte Bericht bleibt bei höchstens 65.536 UTF-8-Bytes, mit sichtbarem Kürzungshinweis.

Harness: [`qa/exploratory/published-run-results/journey.mjs`](../../../qa/exploratory/published-run-results/journey.mjs)
