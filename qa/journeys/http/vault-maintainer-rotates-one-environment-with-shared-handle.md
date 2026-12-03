# vault-maintainer-rotates-one-environment-with-shared-handle

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rotate one environment’s vault item and independently verify the other environment’s item and version are unaffected.  
**Who:** Vault maintainer  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.  
**When:** Rotate one environment’s vault item and independently verify the other environment’s item and version are unaffected.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Rotation advances the development item version while preserving the separately stored production item with the same handle.

Harness: [`qa/exploratory/people-delivery-and-history/journey.mjs`](../../../qa/exploratory/people-delivery-and-history/journey.mjs)
