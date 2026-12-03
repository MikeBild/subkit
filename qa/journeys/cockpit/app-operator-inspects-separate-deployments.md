# app-operator-inspects-separate-deployments

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zwei App-Deployments vor einer Änderung eindeutig zuordnen  
**Who:** Workspace-Administrator  
**Given:** Signierter Linux-Release, synthetische App-Caller, zwei parallele Deployments und eigener Empfänger. Unabhängige HTTP-, Ledger- und Empfängerbelege.  
**When:** Produkt- und Vorschau-App separat mit der signierten CLI öffnen und Identitäten, Workflow, Bereitschaft und Nutzung gegen HTTP und Ledger lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Pro App stimmen Caller und Workflow mit den HTTP-Daten überein. Bereitschaft und Nutzung sind dem richtigen Deployment zugeordnet.

Harness: [`qa/exploratory/app-lifecycle/journey.mjs`](../../../qa/exploratory/app-lifecycle/journey.mjs)
