# intake-cli-move-preserves-original-item

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einen Intake-Eintrag unter Beibehaltung des Originals umsortieren  
**Who:** Workspace-Mitglied  
**Given:** Signierte v12.1.6 auf Managed Linux. Zwei getrennte synthetische Workspaces mit jeweils zwei echten Mitgliedern und frischen CLI-/HTTP-Lesevorgängen.  
**When:** Einen ausgewählten Eintrag im Terminal verschieben und in beiden Kategorien aus einer anderen Sitzung lesen.  
**Read back through:** CLI und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der ausgewählte Eintrag erscheint unter derselben ID mit unverändertem Titel und Original in der Zielkategorie. Der Nachbareintrag bleibt am bisherigen Ort.

Harness: [`qa/exploratory/intake-cli-recovery/journey.mjs`](../../../qa/exploratory/intake-cli-recovery/journey.mjs)
