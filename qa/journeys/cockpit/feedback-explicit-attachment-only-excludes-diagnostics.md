# feedback-explicit-attachment-only-excludes-diagnostics

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Expliziten Anhang ohne Diagnostik an die Inbox übergeben  
**Who:** Feedback-Autor und Inbox-Leser  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Diagnostik abwählen, eine Datei explizit anhängen und den Bericht als separates Mitglied öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `feedback-offline`

**Then (acceptance criteria):**

1. Meldung und erlaubter Anhang bleiben lesbar. Diagnostik und Screenshot werden weggelassen.

Harness: [`qa/exploratory/feedback-offline/journey.mjs`](../../../qa/exploratory/feedback-offline/journey.mjs)
