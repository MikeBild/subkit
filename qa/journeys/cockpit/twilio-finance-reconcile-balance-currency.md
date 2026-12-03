# twilio-finance-reconcile-balance-currency

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Kontostand mit Dezimalbetrag und Währung abgleichen  
**Who:** Finanzoperator  
**Given:** Signierte Engine, CLI und Cockpit in Managed Cloud Linux. Ausschließlich synthetischer Twilio-kompatibler Loopback-Empfänger und reservierte Beispielnummern.  
**When:** Gebundenes account-balance ausführen und Betrag und Währung mit dem unabhängigen Empfängerledger vergleichen.  
**Read back through:** Signiertes CLI, Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `twilio-recipes`

**Then (acceptance criteria):**

1. Das Rezept zeigt den exakten Dezimalbetrag und die Währung des zugeordneten Kontos.

Harness: [`qa/twilio/journey.mjs`](../../../qa/twilio/journey.mjs)
