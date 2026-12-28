# connector-cli-maintain-saved-metadata

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Maintain connector metadata through the CLI  
**Who:** Connector administrator  
**Given:** Isolated metadata check. The egress policy allows no delivery.  
**When:** Create a connector without a delivery test, rename it, and change its target and its check path.  
**Read back through:** CLI  
**Status:** automated · suite `launcher-qa14500-cli`

**Then (acceptance criteria):**

1. An independent read shows the requested changes and all other metadata unchanged.

Harness: [`qa/cli/qa14500/cases.mjs`](../../../qa/cli/qa14500/cases.mjs)
