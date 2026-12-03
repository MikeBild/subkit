# auditor-reopen-filtered-event-across-timezones

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gefiltertes Audit-Ereignis per Link wiederfinden  
**Who:** Audit-Mitglied  
**Given:** Normaler UI-Link ohne künstliche überlange Aktionsliste; keine Aussage zur Aktivierung der als Ereignis erfassten Einstellung.  
**When:** Entscheidungen und Zeitraum wählen, Ereignis öffnen und URL in frischen Sitzungen in UTC und Tokio laden.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Zeitfenster, Entscheidungsfilter und ausgewähltes Ereignis bleiben erhalten. Lokale Darstellung wechselt ohne geänderte UTC-Grenzen.

Harness: [`qa/cockpit-smoke/audit-persistence.mjs`](../../../qa/cockpit-smoke/audit-persistence.mjs)
