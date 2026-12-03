# cross-cli-connector-disable-enable-keeps-configuration

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pause and resume one connector without replacing its saved configuration  
**Who:** Connector catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Pause and resume one connector without replacing its saved configuration  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-connector-catalog-b`

**Then (acceptance criteria):**

1. Disabling and re-enabling from the CLI changes the switch but does not replace the saved connector configuration

Harness: [`qa/exploratory/cross-cli-connector-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-connector-catalog-b/journey.mjs)
