# cockpit-guide-toc-reopens-linked-section

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/web-clipper.en.md:31-43 and apps/cockpit/src/pages/docs.tsx:530-548. A guide section can be addressed through the table of contents and reopened using its fragment.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open a documented guide destination in Cockpit and verify the readback in another browser tab.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-navigation`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/web-clipper.en.md:31-43 and apps/cockpit/src/pages/docs.tsx:530-548. A guide section can be addressed through the table of contents and reopened using its fragment.

Harness: [`qa/exploratory/cockpit-guide-navigation/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation/journey.mjs)
