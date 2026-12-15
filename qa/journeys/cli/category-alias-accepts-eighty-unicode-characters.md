# category-alias-accepts-eighty-unicode-characters

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save an alias at the published character limit even when characters occupy two UTF-16 units.  
**Who:** Catalog curator  
**Given:** Signed runner-selected current-main Engine and CLI, isolated PostgreSQL and object storage, synthetic writer and separate reader.  
**When:** Save an 80-character supplementary-plane alias after an ASCII control.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-qa3-4`

**Then (acceptance criteria):**

1. An alias of 80 Unicode characters fits the OpenAPI maxLength, independently of its UTF-16 width.

Harness: [`qa/cli/catalog-audit/journey.mjs`](../../../qa/cli/catalog-audit/journey.mjs)
