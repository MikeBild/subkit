# branding-reset-restores-defaults-and-can-reapply

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Branding zurücksetzen und erneut anwenden  
**Who:** Workspace-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Aktuellen Stand zurücksetzen, neu laden und Branding erneut anwenden.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** automated · suite `branding`

**Then (acceptance criteria):**

1. Reset stellt Standarddarstellung her; erneute Änderung stellt Palette und Logo wieder her.

Harness: [`qa/exploratory/branding/journey.mjs`](../../../qa/exploratory/branding/journey.mjs)
