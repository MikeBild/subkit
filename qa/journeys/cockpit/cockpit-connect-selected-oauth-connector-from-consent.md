# cockpit-connect-selected-oauth-connector-from-consent

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect the selected OAuth connector and see it update in an open Cockpit list  
**Who:** Cockpit connector operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Click Connect account on the selected connector and choose Allow on the provider consent page.  
**Read back through:** Cockpit Chromium, public HTTP and owned webhook receiver  
**Status:** automated · suite `connector-oauth`

**Then (acceptance criteria):**

1. The correct connector gains an OAuth credential, and the open connector list reacts to the matching success event without a refresh.

Harness: [`qa/exploratory/connector-oauth/journey.mjs`](../../../qa/exploratory/connector-oauth/journey.mjs)
