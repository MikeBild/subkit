# cockpit-publish-first-declared-summary

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Die vorgesehene erste Markdown-Zusammenfassung veröffentlichen  
**Who:** Workflow-Autor und getrennt angemeldeter Leser  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei unterschiedliche deklarierte Zusammenfassungen erzeugen und veröffentlichten Inhalt erneut öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `published-run-results`

**Then (acceptance criteria):**

1. Die öffentliche Laufansicht enthält die erste deklarierte Zusammenfassung. Die interne Alternativfassung bleibt unpubliziert.

Harness: [`qa/exploratory/published-run-results/journey.mjs`](../../../qa/exploratory/published-run-results/journey.mjs)
