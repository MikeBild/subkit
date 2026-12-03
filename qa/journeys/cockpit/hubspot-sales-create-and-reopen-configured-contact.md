# hubspot-sales-create-and-reopen-configured-contact

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Konfigurierten HubSpot-Kontakt anlegen und erneut öffnen  
**Who:** Vertrieb und Support  
**Given:** Signierter Cloud-Release und kontrollierter HubSpot-HTTP-Anbieter. Live-Zugang und Suchindex eines echten Mandanten ungeprüft.  
**When:** Explizit gebundene synthetische POST-Vorlagen freigeben und Kontakt per E-Mail und ID prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `hubspot-recipes`

**Then (acceptance criteria):**

1. Genau ein Kontakt entsteht und beide Suchwege lesen dieselbe gespeicherte Identität.

Harness: [`qa/exploratory/recipes-hubspot/journey.mjs`](../../../qa/exploratory/recipes-hubspot/journey.mjs)
