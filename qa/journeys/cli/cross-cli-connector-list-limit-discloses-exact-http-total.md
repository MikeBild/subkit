# cross-cli-connector-list-limit-discloses-exact-http-total

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Show the number of omitted connectors when limiting terminal rows  
**Who:** Connector catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Show the number of omitted connectors when limiting terminal rows  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-connector-catalog-b`

**Then (acceptance criteria):**

1. A limited terminal list discloses the independently measured number of connectors and how to see all

Harness: [`qa/exploratory/cross-cli-connector-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-connector-catalog-b/journey.mjs)
