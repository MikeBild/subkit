# intake-cli-default-selects-personal-category

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open your personal intake category in the terminal without a filter  
**Who:** Workspace member  
**Given:** Signed v12.1.6 on Managed Linux. Two separate synthetic workspaces, each with two real members and fresh CLI/HTTP reads.  
**When:** Set the personal defaults of both members, then compare the CLI list without a category against independent HTTP read probes.  
**Read back through:** CLI and HTTP  
**Status:** automated · suite `launcher-qa14507-cli`

**Then (acceptance criteria):**

1. The changed personal default category determines the unfiltered intake CLI list. A second person's setting stays intact.

Harness: [`qa/cli/qa14507/cases.mjs`](../../../qa/cli/qa14507/cases.mjs)
