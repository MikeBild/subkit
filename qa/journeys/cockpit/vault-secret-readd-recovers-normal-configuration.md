# vault-secret-readd-recovers-normal-configuration

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restore a removed Vault handle so the original approved workflow can run again  
**Who:** Workspace Vault operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Re-add the same handle through the signed CLI and rerun the unchanged approved workflow version.  
**Read back through:** Signed Linux CLI, released workflow execution, Cockpit, and independent loopback provider  
**Status:** automated · suite `vault-business`

**Then (acceptance criteria):**

1. Re-adding the same handle restores the documented configuration and the original approved reference can run again.

Harness: [`qa/exploratory/vault-business/journey.mjs`](../../../qa/exploratory/vault-business/journey.mjs)
