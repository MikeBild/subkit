# auditor-reopen-filtered-event-across-timezones

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a filtered audit event again through its link  
**Who:** Audit member  
**Given:** A normal UI link without an artificially overlong action list; no statement about whether the setting recorded as the event is activated.  
**When:** Select decisions and a time range, open an event and load the URL in fresh sessions in UTC and in Tokyo.  
**Read back through:** Cockpit and HTTP  
**Status:** automated · suite `launcher-qa14489-cockpit`

**Then (acceptance criteria):**

1. The time window, the decision filter and the selected event are preserved. The local display changes without changing the UTC boundaries.

Harness: [`qa/cockpit/qa14489/journey.mjs`](../../../qa/cockpit/qa14489/journey.mjs)
