# intake-curator-requires-cockpit-session-for-publishing

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Require a human Cockpit confirmation before publishing a proposed source  
**Who:** Intake curator  
**Given:** Managed Cloud Linux; signed Engine, synthetic isolated workspace, Cockpit browser session, bearer HTTP and independent member HTTP readback.  
**When:** Attempt confirmation with the curator’s bearer key. Read back the proposal and exact marker with a second member, then confirm in Cockpit and repeat the separate member read.  
**Read back through:** Bearer HTTP and authenticated Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The same reviewer’s API key receives HTTP 403 human_confirmation_required and leaves the proposal and knowledge search unchanged. A signed-in Cockpit confirmation publishes the approved source, which a separate member retrieves.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
