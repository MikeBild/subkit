# cli-align-installed-version-to-older-engine

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Installierte CLI gezielt an eine ältere Engine-Version angleichen  
**Who:** CLI-Anwender  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** In isolierter Installation 12.1.6 starten, gegen die gemeldete Engine-Version 12.1.5 update --match-engine ausführen und einen frischen Prozess öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cli-engine-alignment`

**Then (acceptance criteria):**

1. Der frische Prozess meldet 12.1.5; Programm und beide Lizenzdateien stimmen mit dem signierten Paket überein.

Harness: [`qa/cli/engine-alignment-rollback.py`](../../../qa/cli/engine-alignment-rollback.py)
