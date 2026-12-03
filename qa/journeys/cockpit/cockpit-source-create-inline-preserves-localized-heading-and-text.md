# cockpit-source-create-inline-preserves-localized-heading-and-text

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create a localized text source through the browser and reopen the persisted content.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create a localized text source through the browser and reopen the persisted content.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-source-controls-b`

**Then (acceptance criteria):**

1. Submitting a localized source name and Markdown from the browser opens that same source with the persisted text.

Harness: [`qa/exploratory/cockpit-source-controls-b/journey.mjs`](../../../qa/exploratory/cockpit-source-controls-b/journey.mjs)
