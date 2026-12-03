# desktop-http-pdf-inbox-keeps-binary-original-and-readable-summary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the original PDF collected through the Desktop inbox contract  
**Who:** Desktop PDF inbox collector  
**Given:** Managed Cloud, signed Linux Engine in local workspace mode, authenticated HTTP, isolated PostgreSQL and synthetic data.  
**When:** Submit a PDF with a Unicode filename and an invalid PDF control, then read the item and file as an independent member.  
**Read back through:** Engine HTTP with an independent release archive or member HTTP readback  
**Status:** automated · suite `launcher-clipper-desktop-http`

**Then (acceptance criteria):**

1. Files, results and signals reference lines 37–58: PDFs carry a filename summary and exact downloadable attachment; mismatched content returns 422 content_type_mismatch.

Harness: [`qa/exploratory/clipper-desktop-http/journey.mjs`](../../../qa/exploratory/clipper-desktop-http/journey.mjs)
