# mailchimp-marketer-select-audience-and-segment-tags

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Mailchimp-Zielgruppe und ihre Segment-Tags identifizieren  
**Who:** Marketing-Operator  
**Given:** Signierte v12.1.6-Engine; isolierter Mailchimp-kompatibler Loopback-Dienst mit synthetischen Daten. Versand blieb außerhalb des Tests.  
**When:** Find the EU audience among similar names and distinguish its two tags from the US audience.  
**Read back through:** Cockpit, freigegebener Workflow und unabhängiges Dienstjournal  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die EU-Liste wird unter zwei ähnlich benannten Listen erkannt und liefert Wholesale sowie Web sign-up.

Harness: [`qa/exploratory/recipes-mailchimp/journey.mjs`](../../../qa/exploratory/recipes-mailchimp/journey.mjs)
