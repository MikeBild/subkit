# reviewer-publish-and-run-correct-similar-draft

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Den richtigen ähnlich benannten Entwurf freigeben und starten  
**Who:** Workflow operator  
**Given:** Signierte v12.1.6 auf Managed Linux. Zwei getrennte Cockpit-Sitzungen eines Mitglieds und eines Administrators. Synthetische Definitionen ohne externe Ausführung.  
**When:** Den richtigen ähnlich benannten Entwurf freigeben und starten und Zustand unabhängig über HTTP lesen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur der gewählte Entwurf wird genehmigt. Der spätere bewusste Start läuft auf genau dessen Version und erzeugt sein eigenes Ergebnis.

Harness: [`qa/exploratory/multi-user-workflow-design/journey.mjs`](../../../qa/exploratory/multi-user-workflow-design/journey.mjs)
