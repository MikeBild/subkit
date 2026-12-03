# cross-cli-connector-list-flat-keeps-membership

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Switch from grouped to flat presentation without dropping connectors  
**Who:** Connector catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Switch from grouped to flat presentation without dropping connectors  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-connector-catalog-b`

**Then (acceptance criteria):**

1. Flat and grouped terminal lists contain the same connectors, but only the grouped view renders category headings

Harness: [`qa/exploratory/cross-cli-connector-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-connector-catalog-b/journey.mjs)
