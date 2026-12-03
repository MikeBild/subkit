# intercom-support-reply-to-correct-same-name-contact

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Richtigem gleichnamigen Intercom-Kontakt im bestehenden Thread antworten  
**Who:** Integrationsbetreiber  
**Given:** Signierte Engine, Cockpit-Freigaben und unabhängiger Intercom-förmiger HTTP-Empfänger. Keine Live-Konten, echte Nachrichten oder geplante Ausführung.  
**When:** Cedar unter zwei Robin Smith auswählen, Antwort begrenzen und freigeben, beide Threads nachlesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur der ausgewählte Cedar-Thread erhält genau den beabsichtigten Kommentar.

Harness: [`qa/intercom/journey.mjs`](../../../qa/intercom/journey.mjs)
