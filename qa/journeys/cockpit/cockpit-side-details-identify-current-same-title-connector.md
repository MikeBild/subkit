# cockpit-side-details-identify-current-same-title-connector

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gleichnamigen Connector über Details eindeutig identifizieren  
**Who:** Cockpit-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Bei geöffneter Seitenleiste zwischen Test und Production wechseln und Kennung, Slug und aktuellen Endpunkt gegenlesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-object-context`

**Then (acceptance criteria):**

1. Details folgt dem ausgewählten Objekt, auch wenn beide Namen gleich sind.

Harness: [`qa/exploratory/cockpit-object-context/journey.mjs`](../../../qa/exploratory/cockpit-object-context/journey.mjs)
