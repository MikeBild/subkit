# payout-allocate-partials-and-isolate-overpayment

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Auszahlungen je Rechnung zuordnen und Überzahlung aussteuern  
**Who:** Auszahlungsprüfung, Lagerdisposition und Lohnprüfung  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gemischte Überweisungen einlesen, Status je Rechnung prüfen und korrigierten Import auf derselben freigegebenen Version erneut ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `business-data-batch`

**Then (acceptance criteria):**

1. Teilzahlung bleibt offen, Überzahlung geht zur Prüfung und vollständige Zahlung schließt die Rechnung. Korrektur schließt nur die betroffene Überzahlung.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
