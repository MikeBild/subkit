# integration-inbound-retain-trigger-url-after-workflow-rename

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the trigger URL across an active workflow rename  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine, isolated Compose, trusted loopback and synthetic Standard Webhooks senders.  
**When:** Deliver to the original URL, rename through the metadata route, and deliver again to the original URL.  
**Read back through:** Workflow metadata HTTP, inbound webhook HTTP and authenticated execution readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Renaming the active workflow retains the same trigger binding and public slug. The same URL still starts one successful execution.

Harness: [`qa/exploratory/integration-fixtures-package19/journey.mjs`](../../../qa/exploratory/integration-fixtures-package19/journey.mjs)
