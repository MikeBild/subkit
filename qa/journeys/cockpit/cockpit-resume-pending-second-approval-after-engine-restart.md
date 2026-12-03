# cockpit-resume-pending-second-approval-after-engine-restart

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wartende zweite Freigabe nach sauberem Engine-Neustart abschließen  
**Who:** Erstfreigeber und zweiter Prüfer  
**Given:** Geordneter Neustart nur des Release-Engines bei wartender Ausführungsfreigabe. Separate lokale Daten- und Empfängerdienste. Kein laufender Workflow pausiert.  
**When:** Erste Zustimmung speichern, Engine geordnet neu starten und dieselbe Anfrage als frischer zweiter Prüfer öffnen, freigeben und ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Anfrage, Version, Digest, Frist und Review bleiben erhalten. Vor zweiter Zustimmung tritt keine Wirkung ein. Danach ist genau ein freigegebener Lauf möglich.

Harness: [`qa/exploratory/approval-restart/journey.mjs`](../../../qa/exploratory/approval-restart/journey.mjs)
