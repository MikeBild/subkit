# cockpit-guide-german-query-finds-heading-without-umlaut

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the German first-workflow guide by typing an unaccented form of its accented heading.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find the German first-workflow guide by typing an unaccented form of its accented heading.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-search-path-b`

**Then (acceptance criteria):**

1. Das Ergebnis prüfen

Harness: [`qa/exploratory/cockpit-guide-search-path-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-search-path-b/journey.mjs)
