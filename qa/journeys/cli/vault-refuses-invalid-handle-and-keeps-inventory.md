# vault-refuses-invalid-handle-and-keeps-inventory

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Correct a dotted handle without leaving a rejected Vault entry  
**Who:** Workspace Vault curator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Attempt a dotted name through the signed CLI, read the exact inventory as a separate identity and submit a valid hyphenated name.  
**Read back through:** Signed Linux CLI and independent authenticated HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The Engine refuses a dotted handle with HTTP 400 bad_request. A separate identity sees unchanged inventory and the corrected handle persists in both HTTP and CLI.

Harness: [`qa/cli/vault-login/journey.mjs`](../../../qa/cli/vault-login/journey.mjs)
