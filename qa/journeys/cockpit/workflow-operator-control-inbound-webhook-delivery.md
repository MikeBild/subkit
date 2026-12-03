# workflow-operator-control-inbound-webhook-delivery

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Webhook-Ereignis einmalig verarbeiten und Zustellung wieder aktivieren  
**Who:** Workflow-Operator  
**Given:** Isolierter Loopback-Empfänger mit synthetischen Ereignissen. Rechnungen und Tickets wiederholen denselben Binding-Lebenszyklus.  
**When:** Signiertes Ereignis an freigegebene Version senden, Duplikat und ungültige Eingabe prüfen, Binding deaktivieren und erneut aktivieren.  
**Read back through:** HTTP Binding und Cockpit-Freigabe  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur frische, gültige Ereignisse eines aktiven Bindings erzeugen genau eine Ausführung; Ergebnis und Version bleiben unabhängig abrufbar.

Harness: [`qa/exploratory/inbound-webhooks/journey.mjs`](../../../qa/exploratory/inbound-webhooks/journey.mjs)
