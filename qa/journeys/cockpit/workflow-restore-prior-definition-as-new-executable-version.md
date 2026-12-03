# workflow-restore-prior-definition-as-new-executable-version

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Frühere Workflow-Definition als neue ausführbare Version wiederherstellen  
**Who:** Workflow-Autor  
**Given:** Synthetischer lokaler Transform ohne externe Wirkung; fachlicher Zielwert unabhängig gelesen.  
**When:** Zwei genehmigte Versionen mit derselben Eingabe ausführen, frühere Definition in Cockpit wiederherstellen und danach erneut ausführen.  
**Read back through:** Cockpit, HTTP und Release-CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Wiederherstellung erstellt eine neue Version mit früherer Logik und bewahrt alte Versionen und Resultate.

Harness: [`qa/exploratory/workflow-version-rollback/journey.mjs`](../../../qa/exploratory/workflow-version-rollback/journey.mjs)
