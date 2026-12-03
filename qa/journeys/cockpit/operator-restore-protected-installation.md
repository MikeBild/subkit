# operator-restore-protected-installation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Geschützte Installation separat wiederherstellen und prüfen  
**Who:** Self-Host-Betreiber  
**Given:** Neuer interner Compose-Stack, synthetische Daten. Der Zugriff erforderte auf diesem Backend ein temporäres Loopback-Relay; kein Upgrade oder externer Provider geprüft.  
**When:** Konsistenten DB-/Objektspeicher sichern, verschlüsselte Kopie unter identischem Release isoliert wiederherstellen und als Benutzer neu lesen.  
**Read back through:** Compose, CLI, HTTP und Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Workflow, verknüpfte Wissensdaten, frühere Dateiversionen und Vault sind am Sicherungspunkt lesbar; spätere Änderungen bleiben nur an der Quelle.

Harness: [`qa/exploratory/self-host-recovery/journey.mjs`](../../../qa/exploratory/self-host-recovery/journey.mjs)
