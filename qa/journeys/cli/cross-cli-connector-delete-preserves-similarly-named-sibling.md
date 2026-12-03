# cross-cli-connector-delete-preserves-similarly-named-sibling

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Remove the selected connector by ID and retain a similarly named sibling  
**Who:** Connector catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Remove the selected connector by ID and retain a similarly named sibling  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-connector-catalog-b`

**Then (acceptance criteria):**

1. Explicit CLI deletion removes only the identified connector and its sibling reopens unchanged

Harness: [`qa/exploratory/cross-cli-connector-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-connector-catalog-b/journey.mjs)
