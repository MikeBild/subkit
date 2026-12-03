# appointment-rebook-dst-gap

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nicht existente lokale Terminzeit korrigieren  
**Who:** Finanzprüfer und Terminoperator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Chicago 02:30 beim Frühjahrswechsel zuerst ohne Auflösung eingeben, dann den späteren Zeitpunkt wählen und New Yorker Empfängeransicht prüfen.  
**Read back through:** Freigegebener Workflow und unabhängige Ergebnis-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ungültige Ortszeit wird abgewiesen. Korrektur ergibt 03:30 Chicago und 04:30 New York für denselben Zeitpunkt.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
