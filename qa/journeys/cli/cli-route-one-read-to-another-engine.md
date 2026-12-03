# cli-route-one-read-to-another-engine

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einzelne Statusabfrage an eine andere Umgebung richten  
**Who:** CLI-Betreiber  
**Given:** Temporäre Konfiguration und zwei isolierte simulierte HTTP-Engines; keine echten Konten oder Provider.  
**When:** Read health with --profile secondary, then start a new CLI process and read health without override.  
**Read back through:** Signierte Linux-CLI und Loopback-HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A single health read reaches the explicitly selected engine. The next unqualified read reaches the original active engine.

Harness: [`qa/cli/profile-boundaries.py`](../../../qa/cli/profile-boundaries.py)
