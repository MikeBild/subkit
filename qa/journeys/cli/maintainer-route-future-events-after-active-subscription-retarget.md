# maintainer-route-future-events-after-active-subscription-retarget

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Künftige Ereignisse einer aktiven Subscription an ein neues Ziel leiten  
**Who:** Integration maintainer  
**Given:** Signierte v12.1.6 auf Managed Linux mit kontrollierten HTTP-Loopback-Empfängern und dokumentierter permissiver Einstellung der Wegwerf-Engine. Echte Workflow-Ereignisse und keine externen Dienste.  
**When:** Aktives Ziel im CLI wechseln und je ein Workflow-Ereignis vor und nach dem Wechsel unabhängig beobachten.  
**Read back through:** CLI, HTTP und Empfängerjournal  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die aktive Subscription sendet neue passende Ereignisse nur an ihr neues Ziel. Das unabhängige Abonnement und die gespeicherten Ziele früherer Zustellungen bleiben erhalten.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
