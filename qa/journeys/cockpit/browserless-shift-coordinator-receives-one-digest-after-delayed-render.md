# browserless-shift-coordinator-receives-one-digest-after-delayed-render

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read two matching delayed shift rows with normalized times and deliver one digest to the intended receiver.  
**Who:** Shift coordinator  
**Given:** Signed v12.1.6 Engine. Owned local Chromium Browserless-compatible renderer and independently authenticated SendGrid-compatible loopback receiver. Configured variant uses the published transform workaround and exact connector bindings. Nonempty deliveries use finite authority after exact one-shot approval refused the downstream request.  
**When:** Read two matching delayed shift rows with normalized times and deliver one digest to the intended receiver.  
**Read back through:** Authenticated Cockpit and owned browser/receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Read two matching delayed shift rows with normalized times and deliver one digest to the intended receiver.

Harness: [`qa/exploratory/recipes-browserless/journey.mjs`](../../../qa/exploratory/recipes-browserless/journey.mjs)
