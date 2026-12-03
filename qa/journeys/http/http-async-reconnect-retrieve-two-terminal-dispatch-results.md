# http-async-reconnect-retrieve-two-terminal-dispatch-results

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nach Prozesswechsel zwei asynchrone Dispatch-Ergebnisse getrennt abrufen  
**Who:** Asynchroner HTTP-Dispatch-Client  
**Given:** Signierte lokale HTTP-API mit begrenztem Client und synthetischem Transform. Kein Schreiben an externe Systeme.  
**When:** Zwei 202-Quittungen speichern, Prozess beenden, in neuem Prozess nach gespeicherten IDs bis zum Abschluss lesen.  
**Read back through:** Release HTTP API und getrennte Clientprozesse  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. HTTP 202 liefert unterschiedliche IDs. Nach Wiederverbindung sind die korrekten zwei abgeschlossenen Ergebnisse abrufbar und ein Replay legt keinen dritten Lauf an.
