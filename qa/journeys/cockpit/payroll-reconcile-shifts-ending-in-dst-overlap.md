# payroll-reconcile-shifts-ending-in-dst-overlap

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Arbeitszeit und Bruttolohn bei doppelter Ortszeit bestimmen  
**Who:** Auszahlungsprüfung, Lagerdisposition und Lohnprüfung  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei Schichten ohne Auswahl für die wiederholte Stunde einreichen, danach mit expliziter früherer bzw. späterer Auswahl erneut prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `business-data-batch`

**Then (acceptance criteria):**

1. Mehrdeutige Angaben erzeugen keinen Bericht. Explizite Auswahl ergibt zwei verschiedene Dauern und passende Bruttobeträge.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
