# signed-out-feedback-reaches-operator-with-original-screenshot

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ohne Anmeldung Feedback mit Original-Screenshot an Operator übergeben  
**Who:** Feedback-Autor und Inbox-Leser  
**Given:** Abgemeldeter Meldender und separater angemeldeter Operator. Vergleich lief auf einer getrennten Installation; gemeinsame Engine-Mandantentrennung nicht gemessen.  
**When:** Meldung auf Anmeldeseite absenden. Als Operator die Inbox öffnen und PNG über den dokumentierten Files-Endpunkt laden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Genau eine anonyme Meldung mit Kontakt und Nachricht erscheint. Der Operator kann denselben PNG-Inhalt abrufen.

Harness: [`qa/exploratory/cockpit-feedback/anonymous.mjs`](../../../qa/exploratory/cockpit-feedback/anonymous.mjs)
