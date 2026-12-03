# cockpit-package-preview-cancel-keeps-target-unchanged

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einen Paketimport nach Vorschau abbrechen und den Zielbestand bewahren  
**Who:** Destination workspace owner  
**Given:** Managed Linux, two separately initialized signed Engine processes with separate databases and buckets, synthetic package and fresh Cockpit session.  
**When:** Preview a ZIP with a new workflow and dependency, cancel, reopen target settings, and read target inventories before applying the same archive as a control.  
**Read back through:** Cockpit package settings and independent installation inventory API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Canceling a package preview creates no workflow, connector or installation in the destination.

Harness: [`qa/exploratory/cockpit-package-lifecycle/journey.mjs`](../../../qa/exploratory/cockpit-package-lifecycle/journey.mjs)
