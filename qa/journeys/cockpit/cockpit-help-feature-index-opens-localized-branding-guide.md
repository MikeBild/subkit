# cockpit-help-feature-index-opens-localized-branding-guide

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Lokales Branding-Kapitel aus dem Funktionsverzeichnis öffnen  
**Who:** Cockpit-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Branding-Zeile im englischen und deutschen Funktionsverzeichnis auswählen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-help`

**Then (acceptance criteria):**

1. In beiden Sprachen führt der Kapitelverweis zum lokalisierten Branding-Leitfaden.

Harness: [`qa/exploratory/cockpit-help/cases.mjs`](../../../qa/exploratory/cockpit-help/cases.mjs)
