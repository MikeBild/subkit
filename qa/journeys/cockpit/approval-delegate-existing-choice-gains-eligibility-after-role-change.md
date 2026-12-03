# approval-delegate-existing-choice-gains-eligibility-after-role-change

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gespeicherte Vertretung nach autorisierter Rollenänderung einsetzen  
**Who:** Mitglied und Administrator  
**Given:** Isolierter Workspace und reale Freigabe. Push und Zustellzeitpunkt unverifiziert.  
**When:** Nicht berechtigte Vertretung speichern, durch einen Administrator zum Mitglied machen und dieselbe offene Freigabe erneut lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Freigabe bleibt zunächst beim Anfragenden und nennt nach Rollenänderung die gespeicherte Vertretung ohne erneutes Speichern.

Harness: [`qa/notification-delegate/journey.mjs`](../../../qa/notification-delegate/journey.mjs)
