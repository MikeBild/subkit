# intake-curator-reviews-category-without-using-unrelated-items

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Start a category-scoped review and reopen the selected intake items in chat  
**Who:** Intake curator  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Start a German-language review of a category with two entries, then open its saved conversation in a fresh browser context.  
**Read back through:** Signed Linux CLI, HTTP API and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Start review from one category and reopen its review conversation to verify the other category is outside the selected scope.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
