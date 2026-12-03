# cockpit-repair-invalid-request-path

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from a rejected request path and keep the repaired value  
**Who:** Workflow author  
**Given:** Synthetic workflow on a digest-pinned release stack.  
**When:** Apply an empty path, correct it, save, and reopen from a fresh browser context.  
**Read back through:** Released Cockpit in Chromium  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ein leerer Pfad löst einen verständlichen Validierungshinweis aus. Nach Korrektur und Speichern zeigt eine neue Browsersitzung den korrigierten Pfad.
