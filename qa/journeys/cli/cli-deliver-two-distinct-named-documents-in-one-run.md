# cli-deliver-two-distinct-named-documents-in-one-run

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pass the purchase order and matching receipt as two document inputs in one saved run  
**Who:** Receiving clerk  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Save a workflow whose step posts an order part and a receipt part to a loopback receiver, then run it once with the signed CLI and two repeated --input-file options.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated · suite `cli-workflow-documents` · [#608](https://github.com/MikeBild/subkit/issues/608)

**Then (acceptance criteria):**

1. Pass the purchase order and matching receipt as two document inputs in one saved run
2. One CLI run with two named --input-file options succeeds and delivers each document unchanged in its own input slot.

Harness: [`qa/cli/workflow-operations/documents.mjs`](../../../qa/cli/workflow-operations/documents.mjs)
