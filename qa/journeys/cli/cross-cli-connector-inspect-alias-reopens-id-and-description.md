# cross-cli-connector-inspect-alias-reopens-id-and-description

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Compare terminal get and inspect against a persisted localized connector  
**Who:** Connector catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Compare terminal get and inspect against a persisted localized connector  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-connector-catalog-b`

**Then (acceptance criteria):**

1. Get and its inspect alias reopen the same stable connector ID and localized description

Harness: [`qa/exploratory/cross-cli-connector-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-connector-catalog-b/journey.mjs)
