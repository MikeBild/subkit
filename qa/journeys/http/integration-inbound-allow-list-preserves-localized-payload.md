# integration-inbound-allow-list-preserves-localized-payload

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Route only the subscribed event type and preserve localized input  
**Who:** Webhook integration operator  
**Given:** Managed Cloud, signed Engine, isolated Compose, synthetic Standard Webhooks sender.  
**When:** Send two validly signed event types to one allow-listed binding, then reopen the matching run.  
**Read back through:** Public webhook HTTP and independent authenticated HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A valid unmatched type receives 401 event_not_subscribed. A valid matching type persists its exact body, type and epoch timestamp.

Harness: [`qa/exploratory/integration-fixtures-package19/journey.mjs`](../../../qa/exploratory/integration-fixtures-package19/journey.mjs)
