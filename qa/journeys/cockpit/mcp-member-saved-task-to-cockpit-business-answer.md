# mcp-member-saved-task-to-cockpit-business-answer

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gespeicherte MCP-Aufgabe starten und ihre Fachfrage im Cockpit beantworten  
**Who:** MCP-Aufgabenoperator und Cockpit-Mitglied  
**Given:** Signierte v12.1.6 auf Managed Cloud Linux, echter Chromium und MCP 2025-03-26 mit demselben Mitglied. Deterministisches Loopback-Modell erzeugt die Frage und das synthetische Textergebnis anhand der gespeicherten Auswahl. Kein Workbook oder externer Dienst. Kein zweiter Abschluss-, Abbruch- oder Schlaf-Fall.  
**When:** Zwei ähnlich benannte Aufgaben mit Authoring speichern. Mit Read zurückkehren und die gewählte Aufgabe starten. Den aus MCP gelieferten Pfad öffnen, Nord auswählen, Ergebnis prüfen und bestätigen.  
**Read back through:** MCP, Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Authoring speichert ohne Lauf. Read findet anhand des exakten Namens die gewählte Aufgabe, startet genau einen Lauf und liefert dessen ID vor dem Ergebnis. Der angemeldete Eigentümer beantwortet die Fachfrage im verlinkten Cockpit und bestätigt das sichtbare Ergebnis. Die Vergleichsaufgabe bleibt ohne Lauf.

Harness: [`qa/exploratory/mcp-member-task/journey.mjs`](../../../qa/exploratory/mcp-member-task/journey.mjs)
