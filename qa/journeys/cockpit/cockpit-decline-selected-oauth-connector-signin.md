# cockpit-decline-selected-oauth-connector-signin

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decline provider consent and see which connector remains disconnected  
**Who:** Cockpit connector operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Start browser sign-in for a different connector, then choose Deny on the provider consent page.  
**Read back through:** Cockpit Chromium, public HTTP and owned webhook receiver  
**Status:** automated · suite `connector-oauth`

**Then (acceptance criteria):**

1. The matching connector shows a failure with provider_error and remains without an OAuth credential.

Harness: [`qa/exploratory/connector-oauth/journey.mjs`](../../../qa/exploratory/connector-oauth/journey.mjs)
