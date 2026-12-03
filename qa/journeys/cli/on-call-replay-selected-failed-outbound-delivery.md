# on-call-replay-selected-failed-outbound-delivery

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine fehlgeschlagene ausgehende Zustellung gezielt wiederholen  
**Who:** On-call operator  
**Given:** Signierte v12.1.6 auf Managed Linux mit kontrollierten HTTP-Loopback-Empfängern und dokumentierter permissiver Einstellung der Wegwerf-Engine. Echte Workflow-Ereignisse und keine externen Dienste.  
**When:** Einen echten HTTP-503-Zustellversuch im CLI-Verlauf auswählen, Empfänger wiederherstellen und den Versuch einmal wiederholen.  
**Read back through:** CLI, HTTP und Empfängerjournal  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach Wiederherstellung des Empfängers wiederholt der CLI-Befehl den gewählten Zustellversuch mit dem Originalereignis. Ein bereits erfolgreicher Versuch bleibt unverändert.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
