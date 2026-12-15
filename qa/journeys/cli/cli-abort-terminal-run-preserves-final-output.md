# cli-abort-terminal-run-preserves-final-output

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Avoid a false abort confirmation for an already completed execution  
**Who:** Workflow operator  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated · suite `cli-workflow-abort` · [#601](https://github.com/MikeBild/subkit/issues/601)

**Then (acceptance criteria):**

1. Avoid a false abort confirmation for an already completed execution

Harness: [`qa/cli/workflow-operations/abort.mjs`](../../../qa/cli/workflow-operations/abort.mjs)
