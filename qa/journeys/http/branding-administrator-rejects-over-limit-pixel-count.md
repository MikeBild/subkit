# branding-administrator-rejects-over-limit-pixel-count

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Protect the published logo at the four-megapixel limit  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Save a valid logo at the documented four-megapixel boundary, then reject a minimally larger logo without changing the saved asset or revision.  
**Read back through:** HTTP using separate administrator credentials  
**Status:** automated · suite `launcher-qa14488-http-catalog`

**Then (acceptance criteria):**

1. A 4,000,000-pixel PNG is accepted. A 4,002,000-pixel PNG is rejected with HTTP 400 branding_image_invalid and the previous logo and revision remain unchanged.

Harness: [`qa/http-catalog/qa14488/journey.mjs`](../../../qa/http-catalog/qa14488/journey.mjs)
