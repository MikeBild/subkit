# vault-rotate-connector-credential-reuse-approved-workflow

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vault-Zugang am Connector ersetzen und denselben freigegebenen Workflow weiterverwenden  
**Who:** Connector-Administrator  
**Given:** Isolierter DEV-Connector mit kontrolliertem Loopback-Empfänger. Nur Generationslabels und Metadaten; keine Zugangswerte.  
**When:** Freigegebenen Lese-Workflow ausführen, Connector-Zugang in Cockpit ersetzen, denselben Workflow erneut ausführen und Metadaten unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die gleiche Vault-ID erhält eine neue Version. Derselbe freigegebene Workflow verwendet beim nächsten Aufruf den neuen Zugang.

Harness: [`qa/exploratory/vault-connector-rotation/journey.mjs`](../../../qa/exploratory/vault-connector-rotation/journey.mjs)
