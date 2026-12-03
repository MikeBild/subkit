# workspace-admin-rejects-invalid-zone-without-changing-language

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an invalid workspace zone without changing the language  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Reject a malformed IANA zone in a combined update and preserve both the saved workspace zone and the language.  
**Read back through:** HTTP and independent authenticated readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A valid combined update succeeds. An invalid IANA zone in a combined update gives HTTP 422 invalid_timezone and neither its language nor zone takes effect.

Harness: [`qa/exploratory/settings-round3/journey.mjs`](../../../qa/exploratory/settings-round3/journey.mjs)
