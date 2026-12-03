# sendgrid-find-registration-confirmation-template

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Registrierungsbestätigung unter dynamischen SendGrid-Vorlagen finden  
**Who:** Kommunikationsoperator  
**Given:** Signierter v12.1.6-Cockpit-Freigabepfad und isolierte SendGrid-Nachbildung. Vorlage und Rendering im Fixture; kein Versand an externe Postfächer.  
**When:** Freigegebenes Vorlagenlisten-Rezept ausführen und Ergebnis sowie Empfängerjournal getrennt lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die gespeicherte Ausgabe enthält die Bestätigungs- und Wartelistenvorlage getrennt mit den zugehörigen Namen. Es wird keine Mail erzeugt.

Harness: [`qa/exploratory/recipes-communications/run.mjs`](../../../qa/exploratory/recipes-communications/run.mjs)
