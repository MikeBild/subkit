# vault-secret-deletion-stops-dependent-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Diagnose a deleted Vault handle before a dependent request is sent  
**Who:** Workspace Vault operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Delete the synthetic handle through the signed CLI and rerun its existing approved workflow.  
**Read back through:** Signed Linux CLI, released workflow execution, Cockpit, and independent loopback provider  
**Status:** automated · suite `vault-business`

**Then (acceptance criteria):**

1. Deleting the named secret stops its dependent approved run before a new receiver request.

Harness: [`qa/exploratory/vault-business/journey.mjs`](../../../qa/exploratory/vault-business/journey.mjs)
