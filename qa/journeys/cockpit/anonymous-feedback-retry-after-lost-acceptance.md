# anonymous-feedback-retry-after-lost-acceptance

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Anonyme Meldung nach verlorener Annahme genau einmal behalten  
**Who:** Anonymer Melder und Support-Operator  
**Given:** Signierte Cloud-Linux-Engine, zwei isolierte Stacks, echte Chromium-Sitzungen und synthetischer Kontakt/PNG. Der JSON-Client verwirft nur seine erste Annahmeantwort; keine Aussage über Wiederholung im HTML-Formular.  
**When:** Erste Serverantwort am Client verwerfen, denselben Request erneut senden, eine zweite Meldung mit neuer ID absenden.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ein erneuter dokumentierter JSON-POST mit derselben client_request_id liefert die gespeicherte Meldung zurück. Eine neue ID erzeugt einen getrennten Eintrag.

Harness: [`qa/exploratory/anonymous-feedback-triage/journey.mjs`](../../../qa/exploratory/anonymous-feedback-triage/journey.mjs)
