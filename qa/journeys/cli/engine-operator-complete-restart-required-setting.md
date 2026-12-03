# engine-operator-complete-restart-required-setting

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Neustartpflichtige Einstellung übernehmen  
**Who:** Engine-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Wert speichern, Neustarthinweis prüfen, Engine neu starten und erneut lesen.  
**Read back through:** CLI und HTTP  
**Status:** automated · suite `engine-settings-persistence`

**Then (acceptance criteria):**

1. Vor Neustart ist der neue Wert gespeichert und als ausstehend markiert; nach Neustart ist er wirksam.

Harness: [`qa/settings/log-level-persistence.mjs`](../../../qa/settings/log-level-persistence.mjs)
