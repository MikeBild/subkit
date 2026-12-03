# inbound-webhook-reject-wrong-signing-secret

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Webhook-Zustellung mit falschem Signaturschlüssel abweisen  
**Who:** Webhook operator  
**Given:** Isolated signed release instance, synthetic workspace and identities, local receiver and verified teardown.  
**When:** Ein aktives Standard-Webhook-Binding neu lesen, synthetische Lieferungen mit jeweils falschem und richtigem Key senden und die Ausführungsliste neu abrufen.  
**Read back through:** Signed Linux CLI, Cockpit session, public HTTP and loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Eine Lieferung mit falschem Schlüssel wird abgewiesen und erzeugt keinen Lauf. Eine gültige Lieferung erzeugt genau einen erfolgreichen Lauf.

Harness: [`qa/exploratory/connector-boundaries/journey.mjs`](../../../qa/exploratory/connector-boundaries/journey.mjs)
