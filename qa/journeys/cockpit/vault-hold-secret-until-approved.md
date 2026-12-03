# vault-hold-secret-until-approved

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vault-gestützte Anfrage erst nach Freigabe zustellen  
**Who:** Workflow operator  
**Given:** Isolated signed release instance, synthetic workspace and identities, local receiver and verified teardown.  
**When:** Denselben gespeicherten Workflow vor und nach Freigabe durch eine menschliche Cockpit-Sitzung starten und den unabhängigen Empfänger prüfen.  
**Read back through:** Signed Linux CLI, Cockpit session, public HTTP and loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Vor Freigabe erreicht keine Anfrage den Empfänger. Nach Freigabe trifft genau eine Anfrage mit dem richtigen Fixture-Wert ein.

Harness: [`qa/exploratory/vault-secrets/journey.mjs`](../../../qa/exploratory/vault-secrets/journey.mjs)
