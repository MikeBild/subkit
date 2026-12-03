# curator-reopens-conversation-after-implicit-policy-read

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gespräch nach implizitem Lesen einer Wissensquelle aus Usage öffnen  
**Who:** Wissenskurator mit berechtigter Mitgliedssitzung  
**Given:** Signierte Engine und Cockpit auf Managed Cloud Linux. Synthetische Richtlinien und deterministisches lokales Modell. Die Werkzeuge, gespeicherten Antworten und Usage-Navigation liefen im Release.  
**When:** Zwei normale Fragen zu getrennten Richtlinien senden und aus den Usage-Listen in einer frischen Sitzung die ursprünglichen Gespräche öffnen.  
**Read back through:** Cockpit, Tool-Receipts und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Wenn der Assistent eine Quelle ohne explizite Erwähnung findet oder liest, führt Usage zum genau zugehörigen Gespräch. Eine unabhängige Kontrollquelle bleibt getrennt.

Harness: [`qa/implicit-source-usage/journey.mjs`](../../../qa/implicit-source-usage/journey.mjs)
