# knowledge-reader-narrows-search-by-source-tags

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Mitgliedersuche auf ein Quell-Tag eingrenzen  
**Who:** Knowledge-Kurator und getrennt angemeldetes Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ungefilterte Lesersuche mit einer tatsächlichen Suche nach tags=north-domain vergleichen.  
**Read back through:** Release-HTTP-API mit getrenntem Mitglied  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die getaggte Mitgliedersuche liefert genau die passende North-Quelle mit ihrem Tag.

Harness: [`qa/knowledge-withdrawal/journey.mjs`](../../../qa/knowledge-withdrawal/journey.mjs)
