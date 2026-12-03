# cli-knowledge-source-lifecycle

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create, rename and retire a knowledge source while preserving its identity  
**Who:** Knowledge curator  
**Given:** Synthetic knowledge in an isolated Cloud Linux tenant. Real-provider semantic search was outside scope. The bundle used topic.md because the root index is deliberately skipped.  
**When:** CLI create and rename; HTTP readback confirms identity and the new name; supported HTTP delete returns deleted:true and the next GET returns 404.  
**Read back through:** Released CLI and public HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach dem Umbenennen liefert der Einzelabruf die ursprüngliche Quellen-ID mit dem neuen Namen. Nach bestätigtem Löschen liefert derselbe Abruf HTTP 404.

Harness: [`qa/cli/knowledge-lifecycle.py`](../../../qa/cli/knowledge-lifecycle.py)
