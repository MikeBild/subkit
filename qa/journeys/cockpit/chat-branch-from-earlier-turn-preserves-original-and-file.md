# chat-branch-from-earlier-turn-preserves-original-and-file

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Früheres Gespräch mit Anhang abzweigen und Original erhalten  
**Who:** Disposition  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gespräch an einem früheren gespeicherten Beitrag über HTTP abzweigen, Anhang unabhängig herunterladen und im Cockpit nur im Abzweig weiterschreiben.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `conversation-branch`

**Then (acceptance criteria):**

1. Der Abzweig erhält eine neue ID, übernimmt genau den Verlauf bis zum Anker und behält den Anhang mit identischer ID und identischen Bytes. Das Original bleibt nach der Alternativnachricht unverändert.

Harness: [`qa/exploratory/conversation-workspace/history.mjs`](../../../qa/exploratory/conversation-workspace/history.mjs)
