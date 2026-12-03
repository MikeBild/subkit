# product-customer-save-reopen-own-delivery-preference

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eigene Lieferpräferenz speichern und später erneut lesen  
**Who:** Angemeldeter Produktkunde  
**Given:** Signierte Release-Engine auf Managed Cloud Linux, zwei lokale OIDC-Identitäten, echte PostgREST/PostgreSQL-RPCs hinter einem lokalen Gateway. Der Browser-Testclient zeigt die echten API-Antworten. Abbau ohne verbleibende Ressourcen.  
**When:** Je Kunde den freigegebenen Speichervorgang mit der eigenen OIDC-Sitzung starten und nach beiden Speichervorgängen die eigene Lieferpräferenz neu lesen.  
**Read back through:** Produkt-HTTP, Browser-Testclient und unabhängiges PostgreSQL  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Zwei angemeldete Kunden sehen nach erneutem Öffnen jeweils ihre eigene zuvor gespeicherte Lieferpräferenz; der Backend-Bestand enthält genau eine passende Zeile je Kunden-ID.

Harness: [`qa/exploratory/supabase-product/journey.mjs`](../../../qa/exploratory/supabase-product/journey.mjs)
