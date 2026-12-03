# vault-secret-empty-replacement-keeps-version

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an empty replacement while keeping the existing Vault handle usable  
**Who:** Workspace Vault operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Submit an empty replacement in the signed CLI, reread the same handle, and run the approved workflow.  
**Read back through:** Signed Linux CLI, released workflow execution, Cockpit, and independent loopback provider  
**Status:** automated · suite `vault-business`

**Then (acceptance criteria):**

1. An empty replacement is rejected before mutation and leaves the secret version unchanged.

Harness: [`qa/exploratory/vault-business/journey.mjs`](../../../qa/exploratory/vault-business/journey.mjs)
