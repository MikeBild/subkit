# scheduler-exclude-calendar-date-and-resume-with-accurate-history

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Kalenderausnahme entfernen und eindeutige Scheduler-Historie lesen  
**Who:** Zeitplan-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Kalendertag ausschließen, übersprungenen Termin unabhängig lesen, Ausnahme entfernen und nächsten Lauf prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `scheduler-calendar`

**Then (acceptance criteria):**

1. Der ausgeschlossene Termin bleibt in der Historie übersprungen. Der nächste Lauf startet ohne denselben Termin als nachgeholt anzuzeigen.

Harness: [`qa/schedule-calendar/journey.mjs`](../../../qa/schedule-calendar/journey.mjs)
