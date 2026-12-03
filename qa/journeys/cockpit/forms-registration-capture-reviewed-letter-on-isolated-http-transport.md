# forms-registration-capture-reviewed-letter-on-isolated-http-transport

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Geprüften Formularbrief mit richtigem Empfänger im isolierten HTTP-Empfänger erfassen  
**Who:** Formular-Operator  
**Given:** Signierte Engine, Cockpit-Freigabe, echter signierter Formular-Webhook, gewöhnlicher Workflow-HTTP-Connector und isolierter Briefempfänger. Gmail-Dispatcher und Gmail-Zustellung blockiert.  
**When:** Geprüften Workflow freigeben, eine signierte Anfrage zweimal und dann eine neue Anfrage senden. Empfängerprotokolle unabhängig prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Erste und neue Anfrage erzeugen je einen Brief mit richtigem Empfänger, Absender, Betreff und Text. Wiederholung derselben Anfrage erzeugt keinen zweiten Brief.

Harness: [`qa/exploratory/signed-registration-local-transport/journey.mjs`](../../../qa/exploratory/signed-registration-local-transport/journey.mjs)
