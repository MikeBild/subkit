# cockpit-guide-self-hosted-choice-opens-engine-setup

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/intro.en.md:24-29. Run the engine leads from the introduction to the self-hosted guide.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open a documented guide destination in Cockpit and verify the readback in another browser tab.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-navigation`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:24-29. Run the engine leads from the introduction to the self-hosted guide.

Harness: [`qa/exploratory/cockpit-guide-navigation/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation/journey.mjs)
