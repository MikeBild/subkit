# execution-reviewer-distinguishes-caller-from-approver-in-parent-and-child

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Auslösendes Mitglied und freigebenden Admin bei Eltern- und Kindlauf auseinanderhalten  
**Who:** Ausführungs- und Auditprüfer  
**Given:** Signierter Linux-Engine v12.1.6, getrennte synthetische Browser-Sitzungen, isolierte lokale Transform-Workflows und deterministischer Loopback-Modellanbieter für die Aufgabe.  
**When:** Getrennt angemeldete Browser-Sitzungen für Admin und Mitglied; Prüfer liest Freigabe, Elternlauf und verknüpften Kindlauf über HTTP.  
**Read back through:** Cockpit und ausgelieferte HTTP-Lauf- und Auditsichten  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Beide Laufbelege nennen das auslösende Mitglied. Der Kindlauf verweist auf den Elternlauf und die Freigabe nennt separat den Admin.

Harness: [`qa/execution-identity/journey.mjs`](../../../qa/execution-identity/journey.mjs)
