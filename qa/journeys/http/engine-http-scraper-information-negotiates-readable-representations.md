# engine-http-scraper-information-negotiates-readable-representations

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the same crawler information in browser HTML and terminal Markdown via HTTP content negotiation.  
**Who:** Engine operator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Read the same crawler information in browser HTML and terminal Markdown via HTTP content negotiation.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-probe-artifacts-b`

**Then (acceptance criteria):**

1. The same public scraper information is available as actual HTML and as Markdown for a terminal client.

Harness: [`qa/exploratory/engine-http-probe-artifacts-b/journey.mjs`](../../../qa/exploratory/engine-http-probe-artifacts-b/journey.mjs)
