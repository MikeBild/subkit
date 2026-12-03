# skill-usage-reopen-chat-created-by-explicit-mention

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gezielt per @ erwähnten Skill im gespeicherten Chat wiederfinden  
**Who:** Skill-Kurator  
**Given:** Signierter v12.1.6 Engine und Cockpit auf Managed Linux, zwei synthetische Skills, reale API-Key-Sitzungen und gebündeltes Offline-Modell. Keine direkte DB-Einfügung, kein externer Provider.  
**When:** Per sichtbarem @-Picker einen von zwei Skills in einem neuen Gespräch referenzieren. Erneut anmelden, Usage öffnen und gespeichertes Gespräch folgen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach gezielter Auswahl eines Skills per @ im Cockpit-Chat zeigt dessen Usage-Tab nach frischer Anmeldung genau das gespeicherte Gespräch. Der Eintrag öffnet den ursprünglichen Kontext. Der zweite Skill bleibt ohne Gespräch.

Harness: [`qa/exploratory/direct-skill-library/usage.mjs`](../../../qa/exploratory/direct-skill-library/usage.mjs)
