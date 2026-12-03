# self-hosted-owner-chat-recover-after-provider-switch

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ersten Eigentümerchat nach Anbieterwechsel und abgewiesener Anmeldung fortsetzen  
**Who:** Self-hosted-Operator und Workspace-Eigentümer  
**Given:** Signierte Linux-Binärdateien und zwei isolierte Loopback-Anbieter. Bootstrap zunächst mit eingebautem Mock; der versuchte externe Bootstrap-Probeaufruf erreichte den Empfänger nie.  
**When:** Mit Anbieter A im frisch eingerichteten Cockpit chatten, auf B umschalten, abgewiesenen Aufruf beobachten, Zugang korrigieren und Gespräch erneut lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A beantwortet den ersten Turn. Nach der Korrektur beantwortet nur B die Wiederholung. Richtige Anbieterrevision und Antwort bleiben abrufbar.

Harness: [`qa/exploratory/first-run-provider/journey.mjs`](../../../qa/exploratory/first-run-provider/journey.mjs)
