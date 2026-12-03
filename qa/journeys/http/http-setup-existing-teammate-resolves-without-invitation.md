# http-setup-existing-teammate-resolves-without-invitation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An existing eligible member is resolved as the personal approver, without issuing a new invitation.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-setup-teammate-and-service-length`

**Then (acceptance criteria):**

1. An existing eligible member is resolved as the personal approver, without issuing a new invitation.

Harness: [`qa/exploratory/http-setup-teammate-and-service-length/journey.mjs`](../../../qa/exploratory/http-setup-teammate-and-service-length/journey.mjs)
