# operator-change-scheduled-cadence-and-time-zone

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Geänderte Zeitplanzone bis zur tatsächlichen Ausführung prüfen  
**Who:** Zeitplan-Betreiber  
**Given:** Isolierter Release-Stack, zeitlich begrenzte Dev-Freigabe, Workflow-Transformation ohne externe Wirkung.  
**When:** Cron und IANA-Zone eines bestehenden Zeitplans ändern, per HTTP rücklesen und nächsten belegten Termin öffnen.  
**Read back through:** CLI, HTTP und Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Derselbe Zeitplan behält die neue Kadenz und startet zur daraus berechneten UTC-Zeit genau eine verknüpfte Ausführung.
