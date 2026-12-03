# category-curator-merge-preserving-target

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Kategorien zusammenführen und Zielmetadaten bewahren  
**Who:** Katalog-Kurator  
**Given:** Isolierter Katalog mit realen Workflows, Connectors und aufgenommenen Inbox-Einträgen.  
**When:** Quellkategorie mit einer bestehenden Kategorie zusammenführen.  
**Read back through:** CLI und HTTP  
**Status:** automated · suite `categories`

**Then (acceptance criteria):**

1. Ziel behält seinen Zweck, vereint Objekte und Aliasse und verändert keine Aufnahmeinhalte.

Harness: [`qa/exploratory/categories/cases.mjs`](../../../qa/exploratory/categories/cases.mjs)
