# mailchimp-subscriber-joins-intended-audience

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Mailchimp-Abonnent über einen konfigurierten Workflow der richtigen Liste hinzufügen  
**Who:** Marketing-Operator  
**Given:** Signierte v12.1.6-Engine; isolierter Mailchimp-kompatibler Loopback-Dienst mit synthetischen Daten. Versand blieb außerhalb des Tests.  
**When:** Subscribe one synthetic address to EU and independently re-read EU and unchanged US membership.  
**Read back through:** Cockpit, freigegebener Workflow und unabhängiges Dienstjournal  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Eine freigegebene Anmeldung erscheint genau einmal in A-EU. A-US bleibt unverändert.

Harness: [`qa/exploratory/recipes-mailchimp/journey.mjs`](../../../qa/exploratory/recipes-mailchimp/journey.mjs)
