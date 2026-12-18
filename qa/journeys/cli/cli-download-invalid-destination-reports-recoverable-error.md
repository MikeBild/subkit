# cli-download-invalid-destination-reports-recoverable-error

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from an invalid local file-download destination  
**Who:** Warehouse operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Upload a receipt, download it with the signed CLI to a path below a missing directory, then retry with a valid destination.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated · suite `cli-workflow-documents` · [#603](https://github.com/MikeBild/subkit/issues/603)

**Then (acceptance criteria):**

1. Recover from an invalid local file-download destination
2. An invalid local destination fails as a normal file error without a crash trace or a partial file, and a valid retry saves the exact bytes without changing the server object.

Harness: [`qa/cli/workflow-operations/documents.mjs`](../../../qa/cli/workflow-operations/documents.mjs)
