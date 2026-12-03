# self-hosted-bootstrap-provision-owner-once

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Self-hosted-Workspace und Eigentümer einmalig initialisieren  
**Who:** Self-hosted-Operator und Workspace-Eigentümer  
**Given:** Signierte Linux-Binärdateien und zwei isolierte Loopback-Anbieter. Bootstrap zunächst mit eingebautem Mock; der versuchte externe Bootstrap-Probeaufruf erreichte den Empfänger nie.  
**When:** Releasetes subkit init im isolierten Profil ausführen, öffentlichen Status und Eigentümer lesen und Banner-Token erneut verwenden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Setup wechselt auf abgeschlossen und erzeugt genau einen Administrator. Das verbrauchte Token kann das Profil nicht erneut ändern.

Harness: [`qa/exploratory/first-run-provider/journey.mjs`](../../../qa/exploratory/first-run-provider/journey.mjs)
