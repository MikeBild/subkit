# category-curator-rename-preserving-objects

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Kategorie umbenennen und Inhalte bewahren  
**Who:** Katalog-Kurator  
**Given:** Isolierter Katalog mit realen Workflows, Connectors und aufgenommenen Inbox-Einträgen.  
**When:** Neuen Namen vergeben und Originalobjekte per HTTP erneut lesen.  
**Read back through:** CLI und HTTP  
**Status:** automated · suite `categories`

**Then (acceptance criteria):**

1. Objekte behalten IDs; kuratierte Metadaten und alter Name bleiben auffindbar.

Harness: [`qa/exploratory/categories/cases.mjs`](../../../qa/exploratory/categories/cases.mjs)
