# analyst-resume-side-panel-investigation-in-same-browser

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine Workflow-Untersuchung mit derselben Seitenleiste fortsetzen  
**Who:** Workflow analyst  
**Given:** Signierte v12.1.6. Chromium-Neustart desselben Profils, echter Workflow und Audit-API. Die Workflow-Adresse wird bewusst erneut geöffnet.  
**When:** Workflow öffnen, Seitenleiste per Pfeiltasten vergrößern, History wählen, Browser neu öffnen und Overlay schließen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der Browser merkt sich geöffnete Seitenleiste, Breite und gewählten Tab. In schmaler Ansicht liegt die Seitenleiste über der Seite und beim Schließen bleibt das gewählte Objekt erhalten.

Harness: [`qa/exploratory/cockpit-support-resume/journey.mjs`](../../../qa/exploratory/cockpit-support-resume/journey.mjs)
