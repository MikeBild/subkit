# scheduler-route-active-failure-by-workspace-inbox-rule

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fehler eines aktiven Zeitplans über die Workspace-Inbox-Regel steuern  
**Who:** Workspace-Operator und Inbox-Empfänger  
**Given:** Aktiver Scheduler mit echter Minuten-Uhr und eingebauter Workspace-Inbox-Regel; kein Push oder externer Transport.  
**When:** Inbox-Regel pausieren und fortsetzen, während der Zeitplan weiterläuft; Empfänger-Inbox je Ausführungs-ID abrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Beide Zeitplanläufe finden statt. Nur der Fehler bei aktiver Regel erzeugt genau ein ungelesenes Inbox-Element für die richtige Ausführung.

Harness: [`qa/schedule-delivery/journey.mjs`](../../../qa/schedule-delivery/journey.mjs)
