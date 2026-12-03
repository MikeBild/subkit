# approval-owner-invite-and-activate-new-delegate

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Neu eingeladene Freigabevertretung übernimmt die offene Entscheidung  
**Who:** Workspace administrator and invited member  
**Given:** Managed Cloud, verified signed Engine and Cockpit, bundled mock, disposable invite and members, independent identity and attention readback.  
**When:** Prepare an unknown teammate’s invitation in Setup, reopen after CLI join and retry the consumed link.  
**Read back through:** Signed Cockpit Chromium, Linux CLI and HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unused invitation keeps the same pending decision with the administrator. Joining as Member makes that person eligible and routes the original item without resaving the preference.
