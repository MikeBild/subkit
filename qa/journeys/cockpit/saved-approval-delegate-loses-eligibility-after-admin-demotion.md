# saved-approval-delegate-loses-eligibility-after-admin-demotion

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offene Freigabe nach Rollenverlust an die anfragende Person zurückgeben  
**Who:** Anfragender Admin und bisheriger Freigabestellvertreter  
**Given:** Drei getrennte Cockpit-Sitzungen. Laufender Freigabeeintrag mit unabhängiger HTTP-Rücklesung. Kein Web Push und keine Gerätezustellung geprüft.  
**When:** Aktiven Stellvertreter in People von Member auf End user setzen und denselben offenen Eintrag aus getrennten Sitzungen prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die bisherige Stellvertretung bleibt gespeichert, verliert aber die Freigabefähigkeit. Derselbe Eintrag fällt an die anfragende Person zurück.

Harness: [`qa/exploratory/approval-delegate-loss/journey.mjs`](../../../qa/exploratory/approval-delegate-loss/journey.mjs)
