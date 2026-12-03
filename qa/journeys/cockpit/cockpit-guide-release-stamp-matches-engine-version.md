# cockpit-guide-release-stamp-matches-engine-version

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/desktop-sign-in.en.md:48-50 and apps/cockpit/src/pages/docs.tsx:105-116. The documentation footer identifies the current engine release.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Operate the Cockpit guide and independently verify the clipboard or Engine descriptor.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-copy-and-version`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/desktop-sign-in.en.md:48-50 and apps/cockpit/src/pages/docs.tsx:105-116. The documentation footer identifies the current engine release.

Harness: [`qa/exploratory/cockpit-guide-copy-and-version/journey.mjs`](../../../qa/exploratory/cockpit-guide-copy-and-version/journey.mjs)
