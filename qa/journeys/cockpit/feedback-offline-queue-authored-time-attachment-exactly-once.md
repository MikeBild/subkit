# feedback-offline-queue-authored-time-attachment-exactly-once

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offline-Feedback nach Verbindung genau einmal zustellen  
**Who:** Feedback-Autor und Inbox-Leser  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Offline senden, danach zweimal erneut verbinden und die Meldung als eigener Leser öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `feedback-offline`

**Then (acceptance criteria):**

1. Die Warteschlange bewahrt Erfassungszeit und Anhang. Der Wiederholungsversuch liefert höchstens einen Inbox-Eintrag.

Harness: [`qa/exploratory/feedback-offline/journey.mjs`](../../../qa/exploratory/feedback-offline/journey.mjs)
