# http-remove-retired-subscription-from-inventory

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Deleting a retired subscription removes its detail and list entry while retaining an independent control entry.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Exercise the signed Engine HTTP contract and verify the outcome using an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-subscriptions-and-preferences`

**Then (acceptance criteria):**

1. Deleting a retired subscription removes its detail and list entry while retaining an independent control entry.

Harness: [`qa/exploratory/http-subscriptions-and-preferences/journey.mjs`](../../../qa/exploratory/http-subscriptions-and-preferences/journey.mjs)
