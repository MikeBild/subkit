# twilio-support-read-specific-delivery

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Konkrete Supportzustellung anhand ihrer SID prüfen  
**Who:** Support-Operator  
**Given:** Signierte Engine, CLI und Cockpit in Managed Cloud Linux. Ausschließlich synthetischer Twilio-kompatibler Loopback-Empfänger und reservierte Beispielnummern.  
**When:** Nachrichten und Anrufe desselben Tages auflisten, die bekannte Nachrichten-SID öffnen und Ziel und Status unabhängig lesen.  
**Read back through:** Signiertes CLI, Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `twilio-recipes`

**Then (acceptance criteria):**

1. Status und Ziel der gewählten Nachricht stimmen mit der unabhängigen Empfängerakte überein.

Harness: [`qa/twilio/journey.mjs`](../../../qa/twilio/journey.mjs)
