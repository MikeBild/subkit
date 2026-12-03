# knowledge-curator-withdraw-source-removes-reader-search

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zurückgezogenes Runbook aus der Mitgliedersuche entfernen und andere Quelle erhalten  
**Who:** Knowledge-Kurator und getrennt angemeldetes Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei ähnlich getaggte Quellen lesen, ausgewähltes Runbook als Kurator löschen und Suche sowie Inhaltsabrufe als Mitglied wiederholen.  
**Read back through:** Release-HTTP-API mit getrenntem Mitglied  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Das zurückgezogene Runbook verschwindet aus Suche und Inhaltsabruf. Die gleich getaggte andere Quelle bleibt auffindbar und lesbar.

Harness: [`qa/knowledge-withdrawal/journey.mjs`](../../../qa/knowledge-withdrawal/journey.mjs)
