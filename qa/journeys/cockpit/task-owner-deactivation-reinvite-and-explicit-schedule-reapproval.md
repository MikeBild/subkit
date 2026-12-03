# task-owner-deactivation-reinvite-and-explicit-schedule-reapproval

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zeitplan einer Aufgabe nach Deaktivierung und Rückkehr des Eigentümers ausdrücklich wieder freigeben  
**Who:** Workspace-Administrator und Aufgaben-Eigentümer  
**Given:** Isolierter v12.1.6-Workspace, synthetische Konten und Offline-Provider. Geprüft bis zum nächsten geplanten Termin; dieser wurde nicht abgewartet.  
**When:** Eigentümer im Cockpit deaktivieren, dieselbe Person wieder einladen, Aufgabe ausdrücklich fortsetzen und neue Dauerfreigabe erteilen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Deaktivierung pausiert die Aufgabe, beendet den offenen Lauf und widerruft die alte Freigabe. Rückkehr oder Fortsetzen allein erneuern die Freigabe nicht; ein ausdrückliches Allow erzeugt eine neue.

Harness: [`qa/exploratory/task-owner-lifecycle/journey.mjs`](../../../qa/exploratory/task-owner-lifecycle/journey.mjs)
