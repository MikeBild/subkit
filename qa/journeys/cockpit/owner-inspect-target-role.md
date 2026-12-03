# owner-inspect-target-role

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zielperson und Rolle einer Einladung prüfen  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open People & access and compare the invited address and role with the pending invitation in the release CLI.  
**Read back through:** Released self-hosted Cockpit, CLI and public membership API  
**Status:** automated · suite `owner-invitation`

**Then (acceptance criteria):**

1. Zieladresse und Mitgliedsrolle stimmen, Einladung bleibt bis zur Annahme ausstehend.
