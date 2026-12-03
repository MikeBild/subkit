# cockpit-rename-workspace-refresh-member-and-served-manifest

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workspace umbenennen und neuen Namen für Mitglieder sowie im App-Manifest lesen  
**Who:** Workspace-Administrator und Mitglied  
**Given:** Zwei isolierte Linux-Stacks; bereits installierter Cockpit-Kontext per API vorbereitet. Beobachtung des vom Server ausgelieferten Manifests; OS-Label nicht geprüft.  
**When:** Workspace-Namen in Cockpit ändern, als frisches Mitglied öffnen und das bestehende authentifizierte Manifest erneut abrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Neuer Name erscheint für Mitglieder und im ausgelieferten Manifest; Workspace-ID, Manifest-ID, Scope und Start-URL bleiben gleich. Ungültiger leerer Name speichert nichts.

Harness: [`qa/exploratory/workspace-rename/journey.mjs`](../../../qa/exploratory/workspace-rename/journey.mjs)
