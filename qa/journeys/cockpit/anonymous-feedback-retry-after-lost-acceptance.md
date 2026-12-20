# anonymous-feedback-retry-after-lost-acceptance

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an anonymous report exactly once after a lost acceptance  
**Who:** Anonymous reporter and support operator  
**Given:** Signed cloud Linux Engine, two isolated stacks, real Chromium sessions and a synthetic contact/PNG. The JSON client discards only its first acceptance response; no claim is made about retries in the HTML form.  
**When:** Discard the first server response on the client, send the same request again, submit a second report with a new ID.  
**Read back through:** Cockpit and HTTP  
**Status:** automated · suite `launcher-qa14475-cockpit`

**Then (acceptance criteria):**

1. A repeated documented JSON POST with the same client_request_id returns the stored report. A new ID creates a separate entry.

Harness: [`qa/cockpit/qa14475/cases.mjs`](../../../qa/cockpit/qa14475/cases.mjs)
