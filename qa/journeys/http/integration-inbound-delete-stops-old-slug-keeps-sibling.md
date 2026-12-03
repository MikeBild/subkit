# integration-inbound-delete-stops-old-slug-keeps-sibling

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Remove one public webhook binding while a sibling stays live  
**Who:** Webhook integration maintainer  
**Given:** Managed Cloud, signed Engine, isolated Compose, synthetic Standard Webhooks sender.  
**When:** Deliver to the first binding, delete it, retry its old URL with a fresh event, then deliver through the sibling.  
**Read back through:** Public webhook HTTP and independent authenticated HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Deleting one binding returns deleted:true. Its public URL returns 404 not_found, while a separately signed sibling starts one new execution.

Harness: [`qa/exploratory/integration-fixtures-package19/journey.mjs`](../../../qa/exploratory/integration-fixtures-package19/journey.mjs)
