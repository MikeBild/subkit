# connector-disable-bound-workflow-and-recover

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gebundenen Connector gezielt deaktivieren und wieder freigeben  
**Who:** Connector administrator  
**Given:** Isolated signed release instance, synthetic workspace and identities, local receiver and verified teardown.  
**When:** Den Connector anlegen und in einem freigegebenen Workflow binden. Während einer bereits zugestellten Anfrage deaktivieren, einen weiteren Lauf starten, dann wieder aktivieren.  
**Read back through:** Signed Linux CLI, Cockpit session, public HTTP and loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die bereits zugestellte Anfrage kann abschließen. Ein neuer Lauf erreicht den Empfänger bei deaktivierter Verbindung nicht. Die Aktivierung stellt die Zustellung derselben Workflow-Version wieder her.

Harness: [`qa/exploratory/connector-boundaries/journey.mjs`](../../../qa/exploratory/connector-boundaries/journey.mjs)
