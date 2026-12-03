# transactional-outbox-rejects-stale-recipient-on-next-queue-entry

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Versand stoppen, wenn der MIME-Empfänger zum vorigen Warteschlangeneintrag gehört  
**Who:** Workflow-Operator  
**Given:** Synthetische Loopback-Warteschlange mit unabhängigen GET-Belegen. Signierte v12.1.6-Engine und reale Chromium-Freigabe. Gmail-Transport, Versand mit passendem Empfänger und Wiederholung nach Versand außerhalb des Versuchs.  
**When:** Zwei Einträge mit gleichem Betreff und unterschiedlichen Empfängern abrufen. Freigegebenen Outbox-Workflow mit zweitem Eintrag und dem MIME-Empfänger des ersten Eintrags ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Engine prüft den Empfänger gegen den aktuellen GET-Eintrag und stoppt den Versand vor Dispatch. Es entsteht kein Versandbeleg.

Harness: [`qa/exploratory/transactional-outbox/journey.mjs`](../../../qa/exploratory/transactional-outbox/journey.mjs)
