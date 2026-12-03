# subscription-deliver-finished-connector-signin-outcome

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Receive completed connector sign-in outcomes at a subscribed integration  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create an active exact-match sign-in-finished subscription and finish one approved and one denied browser sign-in.  
**Read back through:** Cockpit Chromium, public HTTP and owned webhook receiver  
**Status:** automated · suite `connector-oauth`

**Then (acceptance criteria):**

1. An active subscription for connector.oauth.signin_finished receives the matching outcome for each finished connector sign-in. The denial has reason provider_error.

Harness: [`qa/exploratory/connector-oauth/journey.mjs`](../../../qa/exploratory/connector-oauth/journey.mjs)
