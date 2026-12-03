# sendgrid-render-personalized-registration-confirmation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Registrierungsbestätigung aus dynamischer Vorlage personalisieren  
**Who:** Kommunikationsoperator  
**Given:** Signierter v12.1.6-Cockpit-Freigabepfad und isolierte SendGrid-Nachbildung. Vorlage und Rendering im Fixture; kein Versand an externe Postfächer.  
**When:** Freigegebenen Vorlagenversand mit Empfänger und personalisierten Feldern ausführen und gerenderten Inhalt im Fixture-Postfach prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Genau ein Mail-Eintrag für die gewählte Adresse trägt den Vorlagenbetreff und gerenderten Namen sowie Referenz.

Harness: [`qa/exploratory/recipes-communications/run.mjs`](../../../qa/exploratory/recipes-communications/run.mjs)
