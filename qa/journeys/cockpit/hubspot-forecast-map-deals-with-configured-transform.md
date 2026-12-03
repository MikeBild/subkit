# hubspot-forecast-map-deals-with-configured-transform

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Forecast-Deals den passenden Stufen und Eigentümern zuordnen  
**Who:** Vertrieb und Support  
**Given:** Signierter Cloud-Release und kontrollierter HubSpot-HTTP-Anbieter. Live-Zugang und Suchindex eines echten Mandanten ungeprüft.  
**When:** Korrigierte Transform-Variante mit den unveränderten Pipeline- und Eigentümerrezepten ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `hubspot-recipes`

**Then (acceptance criteria):**

1. Unabhängiger Forecast-Verbraucher liest für alle drei Deals die erwarteten Stufen und Eigentümer.

Harness: [`qa/exploratory/recipes-hubspot/journey.mjs`](../../../qa/exploratory/recipes-hubspot/journey.mjs)
