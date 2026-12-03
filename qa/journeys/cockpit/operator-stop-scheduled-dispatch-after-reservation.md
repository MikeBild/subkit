# operator-stop-scheduled-dispatch-after-reservation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Geplanten Versand nach der Reservierung stoppen und den Plan weiterlaufen lassen  
**Who:** Workspace-Administrator  
**Given:** Signierte Engine und gebündeltes Cockpit auf Cloud Linux. Zwei unabhängige Loopback-Empfänger, synthetische Bestellungen und echter Minutentakt. Keine reale Versandplattform.  
**When:** Im Cockpit einen laufenden Versand nach der bestätigten Reservierung und während der blockierten Prüfung stoppen. Den nächsten Minutentermin und beide Empfänger prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die erste Reservierung bleibt einmal erhalten, die gestoppte Bestellung wird nicht versandt. Derselbe aktive Plan startet den nächsten Termin und versendet die neue Bestellung genau einmal.

Harness: [`qa/scheduled-stop/journey.mjs`](../../../qa/scheduled-stop/journey.mjs)
