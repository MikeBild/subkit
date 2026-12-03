# connector-cli-maintain-saved-metadata

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connector-Metadaten per CLI pflegen  
**Who:** Connector-Administrator  
**Given:** Isolierte Metadatenprüfung. Egress-Richtlinie erlaubte keine Zustellung.  
**When:** Connector ohne Zustelltest anlegen, umbenennen und Ziel sowie Prüfpfad ändern.  
**Read back through:** CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Unabhängiges Lesen zeigt die gewünschten Änderungen und unveränderte übrige Metadaten.

Harness: [`qa/exploratory/connectors/cases.mjs`](../../../qa/exploratory/connectors/cases.mjs)
