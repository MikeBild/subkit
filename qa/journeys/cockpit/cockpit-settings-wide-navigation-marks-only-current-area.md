# cockpit-settings-wide-navigation-marks-only-current-area

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Navigate between profile and workspace and expose exactly one current section in the wide settings sidebar.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Navigate between profile and workspace and expose exactly one current section in the wide settings sidebar.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-settings-navigation-b`

**Then (acceptance criteria):**

1. Exactly one wide Settings sidebar link has aria-current, and it moves with the chosen panel.

Harness: [`qa/exploratory/cockpit-settings-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-settings-navigation-b/journey.mjs)
