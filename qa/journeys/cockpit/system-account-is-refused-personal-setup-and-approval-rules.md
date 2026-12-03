# system-account-is-refused-personal-setup-and-approval-rules

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An integration running as a system account can neither read nor change anyone's setup choices or approval rules, while the person keeps theirs.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** With a system account's key: GET and PUT /v1/identity/me/setup (first_job marker), GET /v1/approval-rules, POST /v1/approval-rules/{id}/dismiss and DELETE /v1/approval-rules/{id} on a real rule of the person (offered in a chat by a loopback model, stored by the person in the browser between the two), each followed by the person's read of that rule; the person's API key stores first_job and lists approval rules; the person's browser session reads the setup back; a separate admin key reads user.setup_updated from the audit log; the Engine log is checked independently.  
**Read back through:** Engine HTTP API (system account key, person API key, Cockpit browser session)  
**Status:** automated · suite `launcher-system-account-is-refused-personal-setup-and-approval-rules`

**Then (acceptance criteria):**

1. A person
