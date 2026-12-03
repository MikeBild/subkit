# package-exporter-keeps-unrelated-category-out-of-transfer

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur die gewählte Dateikategorie übertragen  
**Who:** File curator  
**Given:** Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback. Source and target used isolated database and object-store namespaces and separate Chromium sessions.  
**When:** Open the export dialog from the filtered Files page, download the package and import it in a clean target.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Only one selected file is exported. Import stores its original bytes and excludes the other category.

Harness: [`qa/files-results/package.mjs`](../../../qa/files-results/package.mjs)
