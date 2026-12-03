# intake-cli-default-selects-personal-category

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Persönliches Intake-Projekt im Terminal ohne Filter öffnen  
**Who:** Workspace-Mitglied  
**Given:** Signierte v12.1.6 auf Managed Linux. Zwei getrennte synthetische Workspaces mit jeweils zwei echten Mitgliedern und frischen CLI-/HTTP-Lesevorgängen.  
**When:** Persönliche Standardeinstellungen beider Mitglieder setzen, CLI-Liste ohne Kategorie und unabhängige HTTP-Leseproben vergleichen.  
**Read back through:** CLI und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die geänderte persönliche Standardkategorie bestimmt die ungefilterte Intake-CLI-Liste. Die Einstellung einer zweiten Person bleibt erhalten.

Harness: [`qa/exploratory/intake-cli-recovery/journey.mjs`](../../../qa/exploratory/intake-cli-recovery/journey.mjs)
