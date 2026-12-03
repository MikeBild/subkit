# cli-clipper-install-update-preserves-and-selects-profile-destination

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Beim Clipper-Update Ziel bewahren und neue Installationen gezielt konfigurieren  
**Who:** CLI-Anwender  
**Given:** Signierte CLI und Clipper-ZIP im isolierten Linux-Profil. Chromium blockierte die Erweiterung per Richtlinie; Anmeldung, Browser-Aufnahme und Inbox-Übergabe blieben blockiert.  
**When:** Clipper per CLI installieren, CLI-Profil wechseln, bestehende Installation aktualisieren und neue bzw. explizit adressierte Installation prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Bestehende Installation behält die Adresse. Neue Installation nutzt das aktive Profil oder explizite Ziel, ohne andere Installationen zu ändern.

Harness: [`qa/clipper-managed/journey.mjs`](../../../qa/clipper-managed/journey.mjs)
