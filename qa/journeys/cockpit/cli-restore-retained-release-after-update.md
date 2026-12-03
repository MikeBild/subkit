# cli-restore-retained-release-after-update

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vorige CLI-Version nach einem Update wiederherstellen  
**Who:** CLI-Anwender  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Separat 12.1.5 installieren, auf 12.1.6 aktualisieren und aus der neuen Version update --rollback aufrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cli-engine-alignment`

**Then (acceptance criteria):**

1. Neuer Prozess meldet nach dem Rollback 12.1.5; die drei wiederhergestellten Dateien entsprechen den signierten Prüfsummen.

Harness: [`qa/cli/engine-alignment-rollback.py`](../../../qa/cli/engine-alignment-rollback.py)
