# cockpit-docs-reset-recovers-empty-search

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/intro.en.md:29-32 and apps/cockpit/src/pages/docs.tsx:310-335. A documentation search with no matching guides can be reset to restore navigation.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Search or open a guide in Cockpit and verify the readback in another browser tab.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-documentation-discovery`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:29-32 and apps/cockpit/src/pages/docs.tsx:310-335. A documentation search with no matching guides can be reset to restore navigation.

Harness: [`qa/exploratory/cockpit-documentation-discovery/journey.mjs`](../../../qa/exploratory/cockpit-documentation-discovery/journey.mjs)
