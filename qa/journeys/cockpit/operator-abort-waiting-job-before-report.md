# operator-abort-waiting-job-before-report

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur den ausgewählten wartenden Auftrag stoppen  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei Ausführungen derselben Version starten und ausschließlich die ausgewählte per CLI abbrechen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `operator-remediation`

**Then (acceptance criteria):**

1. Abgebrochener Lauf liefert keinen Bericht. Parallel gestarteter Auftrag beendet sich mit seinem eigenen Bericht.

Harness: [`qa/exploratory/operator-remediation/journey.mjs`](../../../qa/exploratory/operator-remediation/journey.mjs)
