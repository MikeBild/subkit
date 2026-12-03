# owner-withdraw-unused-invitation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Unbenutzte Einladung zurückziehen  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Withdraw the pending invitation in Cockpit, inspect membership and reopen the withdrawn link.  
**Read back through:** Released self-hosted Cockpit, CLI and public membership API  
**Status:** automated · suite `owner-invitation`

**Then (acceptance criteria):**

1. Einladung ist nicht mehr verwendbar und dieselbe Adresse kann erneut eingeladen werden.
