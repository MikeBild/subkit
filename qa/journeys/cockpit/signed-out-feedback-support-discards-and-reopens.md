# signed-out-feedback-support-discards-and-reopens

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Erledigte anonyme Meldung mit Anhang ablegen und wieder öffnen  
**Who:** Anonymer Melder und Support-Operator  
**Given:** Signierte Cloud-Linux-Engine, zwei isolierte Stacks, echte Chromium-Sitzungen und synthetischer Kontakt/PNG. Der JSON-Client verwirft nur seine erste Annahmeantwort; keine Aussage über Wiederholung im HTML-Formular.  
**When:** Den Inbox-Eintrag öffnen, über More actions ablegen und erneut anmelden.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ein Support-Operator kann genau eine anonyme Meldung ablegen und in einer frischen Sitzung unter derselben ID mit unverändertem Inhalt und Originalanhang öffnen.

Harness: [`qa/exploratory/anonymous-feedback-triage/journey.mjs`](../../../qa/exploratory/anonymous-feedback-triage/journey.mjs)
