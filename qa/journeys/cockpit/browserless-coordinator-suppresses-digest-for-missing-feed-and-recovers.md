# browserless-coordinator-suppresses-digest-for-missing-feed-and-recovers

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Suppress delivery when the selected feed is missing and send exactly one digest after the feed is restored.  
**Who:** Shift coordinator  
**Given:** Signed v12.1.6 Engine. Owned local Chromium Browserless-compatible renderer and independently authenticated SendGrid-compatible loopback receiver. Configured variant uses the published transform workaround and exact connector bindings. Nonempty deliveries use finite authority after exact one-shot approval refused the downstream request.  
**When:** Suppress delivery when the selected feed is missing and send exactly one digest after the feed is restored.  
**Read back through:** Authenticated Cockpit and owned browser/receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Suppress delivery when the selected feed is missing and send exactly one digest after the feed is restored.

Harness: [`qa/exploratory/recipes-browserless/journey.mjs`](../../../qa/exploratory/recipes-browserless/journey.mjs)
