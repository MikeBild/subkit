# intake-cli-move-preserves-original-item

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Re-sort an intake item while keeping its original  
**Who:** Workspace member  
**Given:** Signed v12.1.6 on Managed Linux. Two separate synthetic workspaces, each with two real members and fresh CLI/HTTP reads.  
**When:** Move a selected item in the terminal and read both categories from a different session.  
**Read back through:** CLI and HTTP  
**Status:** automated · suite `launcher-qa14507-cli`

**Then (acceptance criteria):**

1. The selected item appears in the target category under the same ID with its title and original unchanged. The neighbouring item stays where it was.

Harness: [`qa/cli/qa14507/cases.mjs`](../../../qa/cli/qa14507/cases.mjs)
