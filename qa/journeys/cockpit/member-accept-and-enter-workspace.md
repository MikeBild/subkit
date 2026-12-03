# member-accept-and-enter-workspace

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einladung annehmen und Workspace öffnen  
**Who:** Invited workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Accept the replacement with the released CLI and sign in to Cockpit as the invited member.  
**Read back through:** Released self-hosted Cockpit, CLI and public membership API  
**Status:** automated · suite `owner-invitation`

**Then (acceptance criteria):**

1. Neue Einladung ist einmal einlösbar; Mitglied erreicht den richtigen Workspace.
