# cli-package-transfer-and-reconcile-local-changes

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Transfer a workspace package and preserve a local change  
**Who:** Workspace operator  
**Given:** Two isolated workspaces on two Engines of the subject under test, a synthetic connector and an unpublished workflow. Export, cancellation, installation and reconciliation belong to one goal.  
**When:** Export a selective ZIP, cancel the preview, then install it and, after a local edit, import it again.  
**Read back through:** Signed Linux CLI and HTTP  
**Status:** automated · suite `launcher-qa14481-cli`

**Then (acceptance criteria):**

1. Only the selected artifacts and their required dependency are imported. Cancelling installs nothing; a repeated import and a conflict do not overwrite local changes.

Harness: [`qa/cli/qa14481/cases.mjs`](../../../qa/cli/qa14481/cases.mjs)
