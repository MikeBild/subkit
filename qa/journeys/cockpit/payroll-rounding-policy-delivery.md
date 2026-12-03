# payroll-rounding-policy-delivery

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Lohnabrechnungsbeleg mit gewählter Rundungsregel abstimmen und übergeben  
**Who:** Payroll operator  
**Given:** Signierte v12.1.6 Engine und Cockpit, synthetisches Loopback-Register, keine echten Buchungen.  
**When:** Den Workflow in Cockpit freigeben, Belege mit explizitem Half-even und Half-up starten, Register und Ergebnis lesen.  
**Read back through:** Cockpit, HTTP-Rücklesung und unabhängiges synthetisches Register  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Das Register erhält je einmal die Beträge der gewählten Rundungsregel einschließlich Gutschrift. Der gespeicherte Lauf enthält dieselben Beträge.

Harness: [`qa/business-data/delivery-goals.mjs`](../../../qa/business-data/delivery-goals.mjs)
