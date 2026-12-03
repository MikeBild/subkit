# connector-cockpit-edit-and-restore-https

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** HTTPS-Connector im Cockpit ändern und zurücksetzen  
**Who:** Connector-Administrator  
**Given:** Synthetische HTTPS-Metadaten; keine Zustellung.  
**When:** Gültige Adresse speichern, Dialogänderung abbrechen, ungültige Eingabe prüfen und vorherige Konfiguration wiederherstellen.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Gespeicherte HTTPS-Konfiguration bleibt nach Wiederöffnung erhalten; Abbruch und ungültige Eingabe ändern sie nicht.

Harness: [`qa/exploratory/connectors/cases.mjs`](../../../qa/exploratory/connectors/cases.mjs)
