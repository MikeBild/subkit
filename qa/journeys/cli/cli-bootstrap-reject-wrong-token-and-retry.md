# cli-bootstrap-reject-wrong-token-and-retry

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a wrong bootstrap token and recover setup  
**Who:** Self-hosted workspace operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Run init with the wrong token, check setup state and profile absence, then retry with the valid token.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated · suite `cli-setup-category`

**Then (acceptance criteria):**

1. Reject a wrong bootstrap token without saving a profile or completing setup. A valid token can then establish the sole intended administrator.

Harness: [`qa/cli/setup-category/cases.mjs`](../../../qa/cli/setup-category/cases.mjs)
