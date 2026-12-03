# mailchimp-read-intended-campaign-engagement

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Kennzahlen der echten Mailchimp-Kampagne unter ähnlichen Namen abrufen  
**Who:** Marketing-Operator  
**Given:** Signierte v12.1.6-Engine; isolierter Mailchimp-kompatibler Loopback-Dienst mit synthetischen Daten. Versand blieb außerhalb des Tests.  
**When:** Identify the real campaign among near names and reopen exact already-seeded engagement metrics.  
**Read back through:** Cockpit, freigegebener Workflow und unabhängiges Dienstjournal  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Für C-APR werden 320 gesendete Nachrichten, 81 eindeutige Öffnungen und 21 eindeutige Klicks angezeigt.

Harness: [`qa/exploratory/recipes-mailchimp/journey.mjs`](../../../qa/exploratory/recipes-mailchimp/journey.mjs)
