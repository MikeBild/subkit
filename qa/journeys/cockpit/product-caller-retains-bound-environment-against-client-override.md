# product-caller-retains-bound-environment-against-client-override

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep a custom app run in the configured product environment  
**Who:** Custom app developer  
**Given:** Managed Cloud Linux, signed Engine and CLI, released Cockpit in Chromium, isolated Compose project and volumes, synthetic app subjects, local issuer and loopback receiver.  
**When:** Approve in Test, run one control request, then a request with x-subkit-environment set to prod. Reopen the stored runs and reconcile receiver receipts.  
**Read back through:** Public HTTP and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An explicit prod header keeps the run in the product’s dev environment and reaches the approved fixture once.

Harness: [`qa/exploratory/recovery-operations/journey.mjs`](../../../qa/exploratory/recovery-operations/journey.mjs)
