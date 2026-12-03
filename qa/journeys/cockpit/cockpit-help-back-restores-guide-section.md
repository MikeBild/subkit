# cockpit-help-back-restores-guide-section

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zur vorherigen Hilfestelle zurückkehren  
**Who:** Cockpit-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Von Set a price zu Export navigieren und Browser-Zurück verwenden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-help`

**Then (acceptance criteria):**

1. Fragment, aktiver Inhaltsverzeichniseintrag und sichtbare Überschrift kehren zur vorherigen Stelle zurück.

Harness: [`qa/exploratory/cockpit-help/cases.mjs`](../../../qa/exploratory/cockpit-help/cases.mjs)
