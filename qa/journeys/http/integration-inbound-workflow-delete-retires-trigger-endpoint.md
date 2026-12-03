# integration-inbound-workflow-delete-retires-trigger-endpoint

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retire the public trigger endpoint by deleting its owning workflow  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine, isolated Compose and synthetic trusted loopback webhook provider.  
**When:** Deliver an initial event, delete its owning workflow, resend to the old endpoint and deliver to an independent workflow endpoint.  
**Read back through:** Workflow deletion HTTP, webhook ingress HTTP and independent authenticated execution readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Deleting the owning workflow removes its reverse-bound webhook. The former URL returns 404 not_found and an independent control URL still starts a run.

Harness: [`qa/exploratory/integration-fixtures-package19/journey.mjs`](../../../qa/exploratory/integration-fixtures-package19/journey.mjs)
