# auditor-reopens-original-execution-caller-after-member-deactivation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After deactivating an active member, reopen an existing workflow execution as an administrator and retain its stored caller identity.  
**Who:** Workspace auditor  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.  
**When:** After deactivating an active member, reopen an existing workflow execution as an administrator and retain its stored caller identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Deactivating an active member preserves the successful execution and its stored caller when a different administrator reopens it.

Harness: [`qa/exploratory/people-delivery-and-history/journey.mjs`](../../../qa/exploratory/people-delivery-and-history/journey.mjs)
