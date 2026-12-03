# recovered-member-run-approved-parent-with-restored-document

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wiederhergestelltes Betriebsdokument im freigegebenen Workflow verarbeiten  
**Who:** Workspace-Mitglied und Betreiber  
**Given:** Signierter Linux-Release, zwei isolierte Projekte. Mitglied lädt reale Datei und übergibt ihren Text an den Workflow. Kein externer Versand und kein Resume geprüft.  
**When:** Als Mitglied frisch anmelden, wiederhergestellte Datei herunterladen, früheren Lauf öffnen und den freigegebenen Eltern-Workflow mit v2 ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. v2 und historische v1 bleiben bytegleich zum Backup. Der frühere Lauf bleibt erreichbar und derselbe freigegebene Workflow verarbeitet wiederhergestellten v2-Text.

Harness: [`qa/exploratory/self-host-recovery/run.sh`](../../../qa/exploratory/self-host-recovery/run.sh)
