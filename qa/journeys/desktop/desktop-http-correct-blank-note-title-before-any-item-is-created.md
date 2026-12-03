# desktop-http-correct-blank-note-title-before-any-item-is-created

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a whitespace-only quick note title without saving an item, then accept a corrected localized title.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject a whitespace-only quick note title without saving an item, then accept a corrected localized title.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-inbox-b`

**Then (acceptance criteria):**

1. A whitespace-only create title is refused without creating a note; a corrected Unicode title creates one independently visible note.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs)
