# member-reopen-consumed-invitation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nach verbrauchter Einladung zur Anmeldung zurückkehren  
**Who:** Invited workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Visit the redeemed link in a fresh browser and inspect the invitation with the CLI.  
**Read back through:** Released self-hosted Cockpit, CLI and public membership API  
**Status:** automated · suite `owner-invitation`

**Then (acceptance criteria):**

1. Verbrauchter Link zeigt terminalen Status und einen Weg zur Anmeldung.
