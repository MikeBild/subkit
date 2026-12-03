# workflow-expiring-approval-notice-same-day-deadline

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ablaufwarnung für eine noch heute endende Freigabe lesen  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cockpit vor Ablauf öffnen und den sichtbaren Termin mit der Uhrzeit und dem API-Hinweis vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `approval-expiry-notice`

**Then (acceptance criteria):**

1. Bei einem Ablauf am selben Kalendertag zeigt der Hinweis heute und die korrekte Frist. Erneuerung lässt sich öffnen.

Harness: [`qa/approval-expiry/journey.mjs`](../../../qa/approval-expiry/journey.mjs)
