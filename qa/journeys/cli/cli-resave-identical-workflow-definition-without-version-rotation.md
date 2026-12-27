# cli-resave-identical-workflow-definition-without-version-rotation

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reapply a repository definition without rotating the workflow version  
**Who:** Workflow maintainer  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Submit the same repository definition and then a revision with a changed transform. Reopen the revision history after each submission through separate HTTP.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `launcher-qa14486-cli`

**Then (acceptance criteria):**

1. Reapplying the exact same definition retains its workflow ID and ordered history. Editing a transform creates exactly one new version on that same workflow.

Harness: [`qa/cli/qa14486/cases.mjs`](../../../qa/cli/qa14486/cases.mjs)
