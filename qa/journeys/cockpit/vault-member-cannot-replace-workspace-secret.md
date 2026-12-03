# vault-member-cannot-replace-workspace-secret

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gemeinsam verwendetes Secret vor Änderungen durch Mitglieder schützen  
**Who:** Workspace member  
**Given:** Isolated signed release instance, synthetic workspace and identities, local receiver and verified teardown.  
**When:** Als Mitglied denselben normalen CLI-Befehl für Workspace- und persönliches Secret ausführen. Workspace-Metadaten frisch öffnen und den bereits freigegebenen Workflow erneut starten.  
**Read back through:** Signed Linux CLI, Cockpit session, public HTTP and loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Das Mitglied darf das Workspace-Secret nicht ersetzen. Die Workspace-Version bleibt gleich und der freigegebene Workflow verwendet weiterhin den ursprünglichen Wert. Das persönliche Secret lässt sich ersetzen.

Harness: [`qa/exploratory/vault-write-role/journey.mjs`](../../../qa/exploratory/vault-write-role/journey.mjs)
