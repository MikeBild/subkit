# chat-composer-capacity-recovery-preserves-queue

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use a full file queue again after removing an entry  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Try to add an eleventh file, remove one of the ten existing entries, then try again.  
**Read back through:** Cockpit and public HTTP readback  
**Status:** automated, known to fail · suite `launcher-qa14505-cockpit` · A refused eleventh file still creates a file. POST /v1/chat/composer/attachments on a full composer answers 409 composer_full and leaves the ten entries unchanged, but the independent reader's GET /v1/files lists one more file than before (10 to 11); the retry after the removal returns that same file id. The stage operation stores the upload (storeUpload) before stageComposerFile checks the capacity and does not remove it on ComposerTrayFullError (apps/engine/src/api/operations/chat-composer.ts, stage handler), so a full composer changes the file inventory partially. Recovery after the removal works.

**Then (acceptance criteria):**

1. While the list is full, nothing changes partially; after the removal, the list accepts the new file.

Harness: [`qa/cockpit/qa14505/journey.mjs`](../../../qa/cockpit/qa14505/journey.mjs)
