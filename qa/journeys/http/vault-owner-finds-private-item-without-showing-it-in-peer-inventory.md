# vault-owner-finds-private-item-without-showing-it-in-peer-inventory

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create a personal vault item, then reopen the owner and peer inventories and verify that it remains visible only to its owner.  
**Who:** Workspace member  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.  
**When:** Create a personal vault item, then reopen the owner and peer inventories and verify that it remains visible only to its owner.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A personal item appears in its owner inventory and a shared control remains visible to both members.

Harness: [`qa/exploratory/people-delivery-and-history/journey.mjs`](../../../qa/exploratory/people-delivery-and-history/journey.mjs)
