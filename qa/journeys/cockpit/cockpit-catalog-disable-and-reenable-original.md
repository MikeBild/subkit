# cockpit-catalog-disable-and-reenable-original

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workflow aus dem aktiven Katalog nehmen und zurückholen  
**Who:** Katalog-Mitglied und Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Workflow deaktivieren, über Disabled prüfen und erneut aktivieren.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `catalog-discovery`

**Then (acceptance criteria):**

1. Der aktive Treffer verschwindet und kehrt mit derselben freigegebenen Version zurück.

Harness: [`qa/catalog-discovery/journey.mjs`](../../../qa/catalog-discovery/journey.mjs)
