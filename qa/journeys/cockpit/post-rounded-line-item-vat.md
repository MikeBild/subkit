# post-rounded-line-item-vat

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** MwSt.-Registereintrag mit offengelegter Einzelrundung erfassen  
**Who:** Accounts payable reviewer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebene Release-Version ausführen und gespeichertes Ergebnis im unabhängigen Lesekonto prüfen.  
**Read back through:** Release-Workflow, Cockpit-Freigabe und getrennte HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Drei Einzelbeträge mit zwei Stellen halfUp; Summe, Basis und Brutto stimmen und die Rundungsregel bleibt mitgespeichert.

Harness: [`qa/business-data/additional-goals.mjs`](../../../qa/business-data/additional-goals.mjs)
