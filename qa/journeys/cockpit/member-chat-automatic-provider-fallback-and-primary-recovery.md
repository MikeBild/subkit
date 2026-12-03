# member-chat-automatic-provider-fallback-and-primary-recovery

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Chat bei vorübergehendem Ausfall automatisch fortsetzen  
**Who:** Workspace-Mitglied  
**Given:** Signierte Engine und Cockpit im Managed Linux. Zwei isolierte Loopback-Anbieter mit synthetischen Antworten und Tokenwerten.  
**When:** Drei Fragen im selben Chat stellen, während der Hauptanbieter verfügbar ist, HTTP 503 liefert und sich wieder erholt.  
**Read back through:** Cockpit, unabhängiges HTTP-Transkript, Empfänger und Usage-Ledger  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der Ersatzanbieter beantwortet die aktuelle Frage beim Ausfall. Beim nächsten Turn wird wieder zuerst der Hauptanbieter versucht.

Harness: [`qa/exploratory/first-run-provider/fallback.mjs`](../../../qa/exploratory/first-run-provider/fallback.mjs)
