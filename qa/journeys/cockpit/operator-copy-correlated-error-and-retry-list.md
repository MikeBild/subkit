# operator-copy-correlated-error-and-retry-list

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Korrelierte Fehlerdaten kopieren und Dateiliste wiederherstellen  
**Who:** Support operator  
**Given:** Signierte v12.1.6. Synthetischer HTTP 503 nur im Fixture-Browser; echte Datei, Clipboard und Wiederherstellung.  
**When:** Fehlerdaten einer vorübergehend nicht verfügbaren Dateiliste kopieren und den vorgesehenen Retry nutzen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Fehlerdetails bieten Code, HTTP-Status, Request-ID und Zeitpunkt. Der Kopierbefehl überträgt sie. Mit Try again öffnet der Operator die gespeicherte Liste wieder.

Harness: [`qa/exploratory/cockpit-support-resume/journey.mjs`](../../../qa/exploratory/cockpit-support-resume/journey.mjs)
