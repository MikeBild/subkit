# chat-composer-member-can-stage-while-system-principal-cannot

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restrict chat composer attachments to human accounts  
**Who:** Member and automation administrator  
**Given:** Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.  
**When:** Use a system account key scoped to conversation read/write, then a member key, to stage the same file.  
**Read back through:** HTTP with independent member storage readback  
**Status:** automated · suite `launcher-qa14503-chat-composer`

**Then (acceptance criteria):**

1. The system request gets HTTP 403 person_required and creates no file. The member request stages exactly one entry with the original bytes.

Harness: [`qa/chat-composer/qa14503/journey.mjs`](../../../qa/chat-composer/qa14503/journey.mjs)
