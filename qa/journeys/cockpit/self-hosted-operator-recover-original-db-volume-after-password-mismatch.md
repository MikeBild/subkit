# self-hosted-operator-recover-original-db-volume-after-password-mismatch

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zugriff auf vorhandenen Workspace nach Datenbankpasswort-Mismatch wiederherstellen  
**Who:** Self-hosted-Operator  
**Given:** Isoliertes bestehendes Compose-Projekt. Original-Datenbankvolume und signierter Engine. Keine Zugangswerte in der Karte.  
**When:** Nur Engine mit abweichender lokaler Konfiguration neu starten, Originalkonfiguration wiederherstellen und Workspace in frischen Clients lesen.  
**Read back through:** Compose, Cockpit, CLI und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Wiederherstellung macht dieselbe Installation wieder bereit. Ursprüngliche Wissensquelle und Workflow-Version bleiben erhalten und ausführbar.
