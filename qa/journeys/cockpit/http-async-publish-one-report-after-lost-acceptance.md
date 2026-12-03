# http-async-publish-one-report-after-lost-acceptance

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Tagesabschluss nach verlorener Annahmebestätigung genau einmal zustellen  
**Who:** Asynchroner HTTP-Dispatch-Client  
**Given:** Signierte Engine und zwei eigene Loopback-Endpunkte. Ein Gateway verwirft die Antwort nach Annahme. Der unabhängige Empfänger protokolliert jede Zustellung ohne Deduplikation.  
**When:** Freigegebenen Tagesbericht per asynchroner HTTP-API starten, die Annahmeantwort gezielt unterbrechen und mit identischem Schlüssel und identischem Payload erneut senden. Cockpit-Historie und Empfängerbuch abgleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der erneute Aufruf gibt die ursprüngliche Ausführungs-ID zurück. Der Empfänger erhält genau einen Bericht für diesen Tag.

Harness: [`qa/exploratory/async-report-retry/journey.mjs`](../../../qa/exploratory/async-report-retry/journey.mjs)
