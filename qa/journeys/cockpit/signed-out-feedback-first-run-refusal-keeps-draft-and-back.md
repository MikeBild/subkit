# signed-out-feedback-first-run-refusal-keeps-draft-and-back

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Entwurf nach Erststart-Ablehnung behalten und zur Anmeldung zurückkehren  
**Who:** Feedback-Autor und Inbox-Leser  
**Given:** Signierte Engine vor regulärer Erstinitialisierung. Abgemeldete Chromium-Sitzung; noch kein Operator vorhanden.  
**When:** Vor Erstinitialisierung die echte Anmeldeseite öffnen, Feedback senden und nach Ablehnung den Rücklink verwenden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ohne verfügbaren Operator lehnt die Engine den Versand ab, der Entwurf bleibt erhalten und Zurück führt zur Anmeldung.

Harness: [`qa/exploratory/cockpit-feedback/no-operator.mjs`](../../../qa/exploratory/cockpit-feedback/no-operator.mjs)
