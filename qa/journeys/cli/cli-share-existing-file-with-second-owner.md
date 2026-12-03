# cli-share-existing-file-with-second-owner

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Share one stored document with a second owning resource  
**Who:** Operations file steward  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Link an existing document to a second connector and independently reopen both inventories and the file content.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Attach one existing file to two real resources without duplicating the object or changing its bytes.

Harness: [`qa/cli/workflow-operations/journey.mjs`](../../../qa/cli/workflow-operations/journey.mjs)
