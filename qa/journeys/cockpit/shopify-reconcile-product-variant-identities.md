# shopify-reconcile-product-variant-identities

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Produkt- und Variantenkennungen im Shopify-Katalog abgleichen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Erste Katalogantwort abrufen und Varianten ihren Produkten und SKUs zuordnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `shopify-recipes`

**Then (acceptance criteria):**

1. Gespeicherter Schritt behält exakte Varianten- und Eltern-IDs sowie SKUs.

Harness: [`qa/exploratory/recipes-shopify/journey.mjs`](../../../qa/exploratory/recipes-shopify/journey.mjs)
