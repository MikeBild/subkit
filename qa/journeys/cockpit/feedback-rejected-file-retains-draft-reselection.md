# feedback-rejected-file-retains-draft-reselection

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nach abgewiesenem Anhang den Entwurf behalten und Datei neu wählen  
**Who:** Feedback-Autor und Inbox-Leser  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ungültigen Anhang senden, im offenen Dialog erneut versuchen und nach Wiederöffnung eine gültige Ersatzdatei wählen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `feedback-offline`

**Then (acceptance criteria):**

1. Text, Bug-Typ und Diagnosewahl bleiben erhalten. Ein weiterer Versand verlangt eine neue Dateiauswahl.

Harness: [`qa/exploratory/feedback-offline/journey.mjs`](../../../qa/exploratory/feedback-offline/journey.mjs)
