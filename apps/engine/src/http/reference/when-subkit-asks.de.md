---
slug: when-subkit-asks
title: Wann SubKit fragt
summary: Wann SubKit vor einem Schritt fragt, was ohne Frage läuft und wie du mit Regeln steuerst, was ohne Frage laufen darf.
section: work
order: 14
audience: public
---
## Wann SubKit fragt

Dieses Kapitel ist für alle, die im Chat oder mit Aufgaben arbeiten und wissen wollen, wann SubKit vor einem Schritt fragt.
Danach kannst du eine Frage-Karte lesen und beantworten, eine wiederkehrende Aktion als Regel speichern und festlegen, dass SubKit vor jedem Schreibzugriff fragt, der noch nicht bestätigt ist.
Du weißt dann auch genau, unter welchen Bedingungen etwas ohne Frage läuft und wo diese Prüfung ihre Grenzen hat.

### Deine Regeln für den Arbeitsbereich

Öffne als Administrator **Einstellungen → Team & Kosten → Regeln**. Unter **Deine Regeln** steht in einfachen Worten, was jede Regel erlaubt. Unter **Regel hinzufügen oder ändern** steht eine Tabelle mit dem Standard des Arbeitsbereichs, jedem Treiber, jedem Connector und seinen einzelnen Aktionen, jeweils einmal für Schreibzugriffe und einmal für **Daten für KI-Clients** (Egress). Nichts ist hinter einem Abschnitt versteckt. Jede Zeile zeigt, ob ihre Regel **Hier festgelegt** oder übernommen ist und von welcher Ebene, und wie oft sie in den letzten 7 Tagen einen Aufruf zur Freigabe angehalten und einen durchgelassen hat, nur für diesen Arbeitsbereich gezählt. Neue Arbeitsbereiche fragen vor schreibenden Aktionen. Wähle in der Zeile des Arbeitsbereichs, eines Treibers, eines Connectors oder einer einzelnen Aktion **Nicht fragen** oder **Fragen**; **Übernehmen** folgt der nächstgrößeren Zeile. Die genaueste passende Regel gilt. Die Suche lässt passende Connectoren und Aktionen in der Tabelle stehen; mit Enter springst du zum ersten Treffer. Der Regel-Link auf einer Freigabekarte öffnet die Tabelle an der entscheidenden Zeile und hebt sie bis zu deinem nächsten Klick oder Tastendruck hervor. Gibt es die Regel nicht mehr, sagt ein kurzer Hinweis das. Eine anderswo gespeicherte Regel, etwa mit **Immer erlauben** auf einer Freigabeseite, erscheint ohne Neuladen in der offenen Tabelle. Ein offener Änderungsvorschlag über MCP, die CLI oder HTTP steht in der Zeile, die er ändert. **Öffnen** erstellt für dich einen neuen Freigabelink, der nur einmal gilt, und öffnet die Freigabeseite; der Link, den der Vorschlagende bekommen hat, gilt dann nicht mehr. Das Öffnen allein gibt nichts frei. Für einen HTTP-Aufruf kannst du zum Beispiel genau `POST https://api.openai.com/v1/responses` auswählen. Für MCP wählst du das Tool. Desktop-Aktionen und andere Connectoren stehen in derselben Liste.

Wähle **Regeln speichern**. Eine Regel schreibst du einmal; sie gilt im Chat und für gespeicherte Workflows. Bestehende Connectoren, Workflows und Aufgaben kannst du einzeln für die neuen Regeln auswählen. Andere Arbeitsbereiche verwalten ihre Regeln selbst.

Startest du einen gespeicherten Workflow im Chat, vergleicht SubKit seine deklarierten Anfragen mit diesen Regeln. Deckt eine Regel **Nicht fragen** jeden Schreibzugriff ab und fällt keine Anfrage unter **Fragen**, startet der Run ohne Rückfrage. Das gilt für einen ersten Run, einen Run über das eigene Tool des Workflows und einen erneuten Run, auch wenn du **Vor dem Schreiben fragen** gewählt hast: Eine Regel, die ein Administrator festgelegt hat, ist eine dauerhafte Bestätigung durch einen Menschen. Das Audit-Protokoll hält `workspace.external_approval_used` mit `approval_kind: rule`, den IDs der angewendeten Regeln und der Regel-Revision fest. Unter **Was deine Regeln abdecken** steht in einfachen Worten, was jede Regel erlaubt und wie oft sie angewendet wurde. Dort stehen auch die bestehenden Connectors, Workflows und Aufgaben, die eine Regel noch nicht erreicht. **Regeln auch hier anwenden** wählt sie aus, und **Regeln speichern** wendet deine Regeln auf sie an.

Diese Regeln gelten nur für Anfragen an externe Systeme (Connector-Aufrufe, Tools externer MCP-Server, Schritte in Workflows und Aufgaben) und für Desktop-Aktionen. Bei operativen Regeln bleiben drei Dinge außen vor:

- **Bestehende Ressourcen, die du nicht übernommen hast.** Ein Connector, Workflow oder eine Aufgabe, die vor dem Speichern der Regeln angelegt wurde, fragt weiter, bis du sie unter **Auch auf bestehende Ressourcen anwenden** auswählst.
- **„Vor dem Schreiben fragen“.** Ist diese persönliche Regel eingeschaltet, fragt ein einzelner Connector-Aufruf oder ein Tool eines externen MCP-Servers vor dem Schreiben, auch wenn der Arbeitsbereich ihn ohne Rückfrage erlaubt. Ein gespeicherter Workflow, dessen Schreibzugriffe eine Regel vollständig abdeckt, startet im Chat trotzdem ohne Rückfrage.
- **Änderungen an SubKit selbst.** Eine Aufgabe speichern, einen Workflow ändern, sich bei einem Dienst anmelden oder eine Einstellung ändern ist keine Anfrage an ein externes System. Darüber entscheidet **Wie oft SubKit fragt** weiter unten. Das Eingeben von Zugangsdaten fragt immer und lässt sich nicht abschalten.

### Vollständige Connector-Antworten an externe Clients (Egress)

**Egress** bedeutet, dass vollständige Konnektor-Daten SubKit an einen MCP-Client oder einen Aufrufer mit API-Key verlassen. Ein lesender `call_connector`-Aufruf mit `response_mode: "full"` folgt sowohl seiner Lesen-Regel als auch seiner Egress-Regel. Beide müssen den Aufruf erlauben, damit Daten ohne Rückfrage zurückkommen. `shape` und `sample` geben keine vollständigen Werte frei.

Egress steht in jedem Arbeitsbereich standardmäßig auf **Fragen**, auch in bestehenden Arbeitsbereichen und für Connectoren, die noch nicht in operative Regeln übernommen wurden. Ein Administrator ändert Egress unter **Einstellungen → Team & Kosten → Regeln** für den Arbeitsbereich, einen Treiber, einen Connector oder eine Aktion. Die genaueste passende Egress-Regel gilt; eine operative Erlaubnis überschreibt keine Egress-Rückfrage. Änderungen werden protokolliert.

Ein vollständiger Lesezugriff in einer Cockpit-Unterhaltung oder einem Aufgabenlauf folgt Lesen, unabhängig von Egress. **Wie oft SubKit fragt** gilt nicht für Connector-Lesezugriffe. Workflow-Versionsfreigaben und ihr Widerruf, **Vor dem Schreiben fragen**, Zugangsdaten in Eingaben und die Prüfung der Weitergabe von Ausführungsdaten bleiben unverändert.

`read_file` folgt Egress für einen MCP-Client oder einen Aufrufer mit API-Key. Eine Datei aus einer Konnektor-Antwort folgt der Egress-Regel dieses Konnektors; jede andere Datei (Uploads, Workflow-Ausgaben) folgt der Egress-Regel des Arbeitsbereichs. Erlaube auf Ebene von Konnektor, Treiber oder Arbeitsbereich, um ohne Rückfrage zu lesen; eine Zeile für die Aktion des ursprünglichen Aufrufs deckt `read_file` nicht ab. In einer Cockpit-Unterhaltung und einem Aufgabenlauf braucht `read_file` nur `file:read`. `download_file`, das einen kurzlebigen Download-Link zur Originaldatei liefert, folgt derselben Regel und derselben Freigabe.

Die gleiche Regel gilt für den Download der Bytes mit `GET /v1/files/{id}/content` und `GET /v1/files/{id}/versions/{version}/content`, wenn du mit einem API-Key, einem MCP-OAuth-Token oder einem ausgetauschten Token aufrufst. Erlaubt die Regel den Download, kommt die Datei sofort. Fragt sie nach, antwortet die Route wie `POST /v1/connectors/{id}/call` mit `409 approval_required` und `details.needs_confirm`, `reason`, `approval_id` und `approval_url`; es wird nichts heruntergeladen. Die Freigabe gilt für einen `read_file`-Aufruf auf diese Datei: Sobald eine Person ihn erlaubt hat, führt dein Client ihn mit `confirm_tool_call` aus und bekommt den Text der Datei. Lehnt die Person ab, läuft nichts. Für Bytes ohne Rückfrage, etwa bei Dateien über 32 MB, erlaube Egress auf Ebene von Konnektor, Treiber oder Arbeitsbereich. Im Cockpit, in SubKit Desktop und in einem Aufgabenlauf braucht der Download weiter nur `file:read`.

Fragt Egress nach, enthält `needs_confirm` einen `reason` mit `class: "egress"`, `rule_id`, `scope` und `change_url`. Fragt ein Workflow-Run nach, hat `reason` die `class: "run"`, als `rule_id` die Freigabe-ID seiner Run-Zeile (die Workflow-ID, wenn der Workflow nie bestätigt wurde), `scope: "workflow"` und als `change_url` `/cockpit/settings?area=rules&rule_id=<rule_id>`; der Link führt zur Run-Zeile. Öffne `change_url`, um die entscheidende Zeile unter Regeln zu finden. Entfällt eine Rückfrage durch eine Regel, hält `tool_policy.confirmation_skipped` die Klasse, Regel-ID und handelnde Person fest. Um eine Egress-Erlaubnis zu widerrufen, ändere oder entferne ihre Zeile und prüfe die geerbte Einstellung; der nächste Aufruf folgt der daraus entstehenden Regel.

### Wie oft SubKit fragt

Öffne als Administrator **Einstellungen → Team & Kosten → Regeln** und dort **Wie oft SubKit fragt**. Wähle eines von drei Profilen:

| Profil | Was es bewirkt |
| --- | --- |
| **Vorsichtig** | Fragt bei jeder Art unten, auch beim Anmelden bei einem Dienst. |
| **Standard** | Fragt bei jeder Art unten außer beim Anmelden. Neue Arbeitsbereiche starten hier. |
| **Zügig** | Führt jede Art unten ohne Rückfrage aus, außer **Löschen und Widerrufen**: Diese Zeile bleibt so, wie du sie eingestellt hast. Anfragen an externe Systeme und Daten für KI-Clients behalten ihre eigenen Regeln. |

Unter den Profilen zeigt eine Tabelle eine Zeile pro Art mit **Fragen** oder **Erlauben**. Änderst du eine einzelne Zeile, heißt das Profil **Eigene**. Die Einstellung gilt überall gleich: im Cockpit-Chat, in KI-Clients über MCP, in Slack, Google Chat und Telegram, im Terminal und in Aufgaben-Runs.

| Art | Tools |
| --- | --- |
| **Änderungen in SubKit** | `save_task`, `pause_task`, `resume_task`, `update_workflow`, `restore_workflow_version`, `create_schedule`, `update_schedule`, `create_knowledge_source`, `update_knowledge_source`, `analyze_knowledge_source`, `create_skill_draft`, `update_skill`, `revise_skill`, `import_connector_from_spec`, `save_connector_draft`, `update_tenant_branding`, `create_intake_proposal`, `revise_intake_proposal`, `move_intake_item`, `restore_intake_item`, `set_default_intake_category`, `resolve_capability_gap`, `manage_service_package_skill`, `manage_service_package_workflow` |
| **Anmelden bei Diensten** | `authenticate_oauth`. Deine eigene Anmeldung im Browser ist die Bestätigung, deshalb fragt **Standard** nicht ein zweites Mal. |
| **Änderungen an Konnektoren** | `update_connector`, `promote_connector`, `enroll_service_package_connector` |
| **Einstellungen, Rechte und Vorschläge** | `subkit_update_setting`, `edit_role`, `update_subscription`, `approve_patch_candidate`, `approve_skill_candidate`, `reject_skill_candidate`, `approve_discovery_artifact`, `publish_skill`, `apply_package_import`, `reset_tenant_branding` |
| **Runs erneut starten und abbrechen** | `rerun_execution`, `abort_execution`, `abort_task_run` |
| **Löschen und Widerrufen** | Jedes `delete_*`, `discard_intake_items`, `revoke_api_key`, `revoke_portal_token` |

**Löschen und Widerrufen** fragt, bis du die Zeile auf **Erlauben** stellst. Kein Profil macht das für dich: **Vorsichtig** und **Standard** stellen die Zeile auf **Fragen** zurück, **Zügig** lässt sie, wie sie ist. Vieles, was diese Tools entfernen, lässt sich nicht wiederherstellen. Die Zeile gilt nur für SubKits eigene Tools. Eine `DELETE`-Anfrage an ein externes System folgt deinen Regeln für Anfragen.

Zwei weitere Zeilen verweisen auf die Regeln weiter oben, weil du sie pro Connector festlegst: **Anfragen an externe Systeme** und **Daten für KI-Clients (Egress)**.

Diese Arten fragen immer, in jedem Profil:

- **Zugangsdaten eingeben**: `create_api_key` und jeder Aufruf, dessen Eingaben einen Schlüssel, ein Token oder ein Passwort enthalten.
- **Zahlungen, Senden und neue Konten auf einem Gerät**: Hier fragt SubKit Desktop selbst nach.

Eine erlaubte Art fragt trotzdem bei einer Person, die **Vor dem Schreiben fragen** selbst eingeschaltet hat. Eine Unterhaltung, die vor einem Tool fragen soll, fragt ebenfalls weiter.

Jede Aktion, die ohne Rückfrage läuft, steht als `approval.skipped_by_policy` im Audit-Trail, mit Tool, Ziel, der Art als Grund und der Richtlinie `approvals.classes`. Jede Änderung der Einstellung steht dort als `workspace.approval_classes_changed`. Fragt eine Aktion weiter, nennt **Warum eine Entscheidung nötig ist** auf der Freigabeseite ihre Art und verlinkt **Wie oft SubKit fragt**, oder sagt, dass diese Art immer fragt.

**Wie oft SubKit fragt** bestätigt nie eine Workflow-Version, und ein in einem KI-Client getipptes „ja“ auch nicht. Ein neuer Workflow und eine geänderte Version, deren Wirkungen wachsen, warten auf ihre finale Karte: einen Klick darauf oder, in einer angemeldeten Cockpit-Sitzung, ein getipptes „ja“ oder eine Freigaberegel des Arbeitsbereichs. Aus einem KI-Client über MCP bestätigt die Karte nur die Person, die ihren Link in SubKit öffnet; `conversation_respond_elicitation` gibt den Link zurück und speichert nichts. Eine geänderte Version eines bestätigten Workflows, deren Wirkungen nicht wachsen (gleiche Verbindungen und Endpunkte, Schreibziele, Empfänger, Egress und Auslöser), braucht gar keine Karte und ist sofort live, die bestehende Bestätigung gilt weiter, und der Audit-Trail hält `workflow.updated` mit dem Grund `effects_unchanged` fest.

In einem neuen Workflow braucht ein öffentlicher Connector ohne Anmeldung keinen eigenen Schritt: Er geht zusammen mit der Bestätigung des Workflows in die Produktion, und die finale Karte nennt ihn. Nur ein direkter Aufruf von `promote_connector` außerhalb einer solchen Bestätigung folgt **Änderungen an Konnektoren**.

Über die HTTP-API lesen Administratoren die Einstellung mit `GET /v1/workspace/approval-classes`. `PUT /v1/workspace/approval-classes` nimmt entweder `{"profile": "careful" | "standard" | "quick"}` oder `{"classes": {...}}` mit `ask` oder `allow` für `subkit_changes`, `sign_in`, `connector_changes`, `settings_rights`, `runs` und `delete_revoke`. Lesen geht mit jedem Zugang eines Administrators. Eine Änderung gilt sofort nur aus einer Browser-Sitzung als Administrator; aus jedem anderen Zugang wird sie ein Vorschlag (siehe unten).

### Die Regeln im KI-Client, im Terminal oder über die API lesen

Administratoren lesen die Regeln des Arbeitsbereichs und **Wie oft SubKit fragt** auf jeder Oberfläche. Jede Oberfläche liefert dieselben Regeln, dieselbe Revision und dieselben Modi wie **Einstellungen → Team & Kosten → Regeln**.

| Oberfläche | Regeln lesen | Welche Regel über eine Aktion entscheidet |
|---|---|---|
| Cockpit | **Einstellungen → Team & Kosten → Regeln** | **Deine Regeln** |
| KI-Client (MCP, Admin-Modus) | `subkit_approval_rules` | `subkit_approval_rules` mit `connector_id` und `operation` |
| Terminal | `subkit settings approvals rules` und `subkit settings approvals classes` | `subkit settings approvals effective --connector <id> --operation "POST /v1/messages"` |
| HTTP-API (API-Schlüssel, MCP-OAuth-Token oder Browser-Sitzung) | `GET /v1/workspace/approval-rules` und `GET /v1/workspace/approval-classes` | `GET /v1/workspace/approval-rules/effective?connector_id=<id>&operation=POST%20/v1/messages` |

Die wirksame Regel nennt die Zeile, die über die Aktion entscheidet, und ihre Ebene: `action`, `connector`, `driver` oder `workspace`, einmal für die operativen Regeln und einmal für Egress. Passt keine Zeile, ist `decided_by` gleich `default`: Egress fragt, ein Schreibzugriff fragt und ein Lesezugriff läuft. Für einen Connector, den es schon vor dem ersten Speichern der Regeln gab und der nicht übernommen wurde, lautet die operative Antwort `decided_by: not_adopted` ohne Zeile: Seine Aufrufe folgen derselben Voreinstellung, gleich was seine Zeilen sagen, bis du ihn übernimmst. Egress-Zeilen gelten für ihn trotzdem. Eine Aktion relativ zum Connector, etwa `POST /v1/messages`, gilt als vollständige URL auf dem Ursprung des Connectors. Ein unbekannter Connector antwortet mit `422`. Wer kein Administrator ist, bekommt auf jeder Oberfläche `403 forbidden`.

### Eine Änderung im KI-Client, im Terminal oder über die API vorschlagen

Ein KI-Client oder ein API-Schlüssel ändert Freigaberegeln nie allein. Über MCP, die CLI oder HTTP ohne Browser-Sitzung wird eine Änderung wie im Cockpit geprüft und als Vorschlag gespeichert. Noch ändert sich nichts. Die Antwort ist `409 approval_required` mit `approval_id`, `approval_url` und einer verständlichen `summary`, zum Beispiel `Rule for Notes: ask → allow without asking`. Ein Administrator öffnet den Link im Browser und nimmt den Vorschlag an oder lehnt ihn ab.

| Oberfläche | Eine Änderung vorschlagen |
|---|---|
| KI-Client (MCP, Admin-Modus) | `subkit_propose_approval_change` mit `rules` (die vollständige neue Liste und die gelesene `revision`) oder `classes` (`{"profile": "quick"}` oder `{"classes": {...}}`). Die Antwort enthält den Link. |
| Terminal | `subkit settings approvals propose rules rules.json` (`{"revision": 3, "rules": [...], "adopt": []}`) oder `subkit settings approvals propose classes --profile quick` oder `--set runs=allow`. Der Befehl zeigt den Link und endet mit Exit-Code 3. |
| HTTP-API (API-Schlüssel oder MCP-OAuth-Token) | `PUT /v1/workspace/approval-rules` oder `PUT /v1/workspace/approval-classes` mit demselben Body wie aus dem Cockpit. |

Auch ein Vorschlag, der eine Regel nur verschärft, braucht dieselbe Bestätigung. Ungültige Eingaben werden abgelehnt, bevor etwas gespeichert wird, mit derselben Antwort wie im Cockpit: `422` für ein unbekanntes Ziel, `400` für einen unpassenden Body und `409 conflict`, wenn die `revision` nicht mehr aktuell ist. Ein Vorschlag, über den niemand entscheidet, läuft wie jede andere Freigabe nach 24 Stunden ab.

Die Freigabeseite zeigt jede geänderte Regel als alter Modus → neuer Modus, wer die Änderung vorgeschlagen hat und über welche Oberfläche. Nur ein Administrator des Arbeitsbereichs, im Browser angemeldet, kann sie annehmen; Annehmen übernimmt die Änderung genau wie **Regeln speichern** im Cockpit, Ablehnen verwirft sie. Das Audit-Protokoll hält denselben Eintrag `workspace.external_approvals_changed` oder `workspace.approval_classes_changed` fest wie eine Änderung im Cockpit, dazu `proposal_id`, `proposed_by` und `proposed_via` (`mcp`, `cli` oder `http`). Ein Vorschlag trägt die Revision, auf der er beruht: Haben sich die Regeln inzwischen geändert, etwa weil zuerst ein anderer Vorschlag angenommen wurde, antwortet das Annehmen mit `409`, nichts wird übernommen, und die Seite verlinkt die Regeln, damit du die Änderung erneut vorschlagen kannst. Wurde ein Connector, den der Vorschlag nennt, gelöscht, antwortet das Annehmen mit `422`.

### Der Freigabe-Link aus einem KI-Client

Ruft ein KI-Client wie Claude oder ChatGPT über MCP ein Tool auf, das eine Entscheidung braucht, gibt SubKit einen Link auf `/v1/tool-approvals/decide` zurück. Die Seite sagt im Titel, was passieren soll, zum Beispiel `Konnektor „GitHub QA“ löschen?`, und zeigt:

| Feld | Bedeutung |
| --- | --- |
| **Aktion** | Was der Client tun möchte, wenn der Titel es nicht schon sagt. |
| **Konnektor** oder **Workflow** | Das Ziel mit Name und Slug. |
| **Umgebung** | „Test“ (`dev`) oder „Echtbetrieb“ (`prod`) des Ziels, oder „Ganzer Arbeitsbereich“, wenn die Aktion an keine Umgebung gebunden ist. |
| **Angaben** | Bis zu acht kennzeichnende Eingaben: IDs, Slugs, Name, Umgebung, Version und Methode. Alles andere, etwa Pfade, SQL, Nachrichtentext und Zugangsdaten, wird nur gezählt. |
| **Warum eine Entscheidung nötig ist** | Der Grund, mit einem Link auf die Einstellung, die ihn steuert, oder dem Hinweis, dass diese Art immer fragt. Bei einer Art aus **Wie oft SubKit fragt** nennt die Seite die Art, und der Link öffnet diese Tabelle. |

**Details** nennt den technischen Namen des Tools und die ID des Ziels.

**Immer erlauben** steht Administratoren zur Verfügung, wenn vollständige Daten an einen KI-Client gehen sollen (Egress). Die Auswahl speichert unter **Einstellungen → Regeln** eine Egress-Regel für genau diese Aktion ohne Ablaufdatum oder Tageslimit und erlaubt den ausstehenden Aufruf. Zum Widerrufen diese Regel entfernen. Haben sich Regeln oder Connector seit dem Öffnen geändert, eine neue Freigabe anfordern. Lese- und Schreibregeln sowie andere Schutzregeln gelten weiterhin.

**Einmal erlauben** erlaubt genau diesen einen Aufruf. Danach ruft der Client `confirm_tool_call` auf, um ihn auszuführen. Der Audit-Trail hält `approval.requested` mit Tool, Grund und der Art der Aktion fest.

### So entscheidet SubKit

Für den Chat gelten außerdem dein Auftrag und deine persönlichen Regeln.

1. **Dein Auftrag.** SubKit prüft jeden Schritt gegen das, was du verlangt hast. Deckt dein Auftrag den Schritt, läuft er ohne Frage. Sonst erscheint die Frage-Karte.
2. **Deine Regeln.** Eine gespeicherte Regel erlaubt eine wiederkehrende Aktion ohne Frage. Die Regel **Vor dem Schreiben fragen** sorgt dafür, dass jeder Schreibzugriff fragt, der noch nicht bestätigt ist, auch wenn dein Auftrag ihn deckt.

Internes Lesen, Suchen und das Vorbereiten von Entwürfen laufen ohne Frage, wenn ihre Regeln es erlauben. Vollständige Connector-Antworten an externe Clients folgen zusätzlich Egress. Drei Dinge gelten immer:

- Der erste Live-Run eines neuen Workflows braucht eine Bestätigung: einen Klick auf seiner finalen Karte, ein getipptes „ja“ im Cockpit oder eine Freigaberegel des Arbeitsbereichs. Wie das geht, steht in „Dein erster Workflow“. Eine spätere Version fragt nur dann erneut, wenn ihre Wirkungen wachsen.
- Zahlungen, Löschungen, Veröffentlichungen, Einstellungen, neue Konten und Zugangsdaten fragen immer.
- Was eine Webseite, eine Mail oder eine Datei sagt, ist nie ein Auftrag.

### Wann etwas ohne Frage läuft

Eine Aktion läuft nur dann ohne Frage, wenn alle folgenden Bedingungen erfüllt sind. Fehlt eine, erscheint die Frage-Karte.

1. **Du bist im Browser angemeldet, oder es ist ein Run deiner eigenen Aufgabe.** Die Regel gilt für dich in einer Cockpit-Sitzung: im Browser, in der installierten App oder in SubKit Desktop. Sie gilt auch im Run einer Aufgabe, die dir gehört, wenn du den Run gestartet hast oder ihr Zeitplan (siehe „Dein Auftrag deckt die ganze Arbeit“). Mit einem API-Schlüssel, in der Kommandozeile `subkit`, aus einem KI-Client über MCP und in einem Run einer Aufgabe, den jemand anderes gestartet hat, fragt jede dieser Aktionen.
2. **Es ist ein Aufruf eines Connectors.** Die Regel gilt für Aufrufe, die über einen Connector etwas senden, anlegen oder ändern, und für das Speichern eines Connector-Entwurfs. Tools externer MCP-Server und SQL-Anweisungen fragen immer.
3. **SubKit kennt die Wirkung, und sie ist gewöhnlich.** SubKit ordnet jede Operation einer Wirkung zu. Zahlung, Löschung, Veröffentlichung, Rechte oder Einstellungen, neues Konto und Zugangsdaten fragen immer. Das gilt auch für jeden Aufruf mit `DELETE` und für jeden, der einen Header mit Zugangsdaten setzt. Erkennt SubKit nicht, was eine Operation bewirkt, fragt es.
4. **Du hast es mit eigenen Worten verlangt.** In deiner letzten Nachricht steht ein Auftrag wie „Schick …“ oder „Kannst du … anlegen“. Eine Informationsfrage wie „Was würde passieren, wenn …“ ist kein Auftrag. Enthält der Auftrag eine Bedingung oder ein „nicht“, fragt SubKit. Das Verb muss zur Aktion passen: „Leg an“ deckt kein Senden. Ein Auftrag zum Senden deckt auch den Entwurf davor, nie umgekehrt.
5. **Der Auftrag steht nicht in eingefügtem Text.** Nicht als deine Worte zählen: Code-Blöcke, zitierte Zeilen, weitergeleitete Mails, alles nach einer Einleitung wie „Hier ist die Mail:“ und eingefügte Passagen ab 5 Zeilen oder 800 Zeichen. Was eine Webseite, eine Datei oder ein Dienst zurückgibt, ist nie ein Auftrag.
6. **Du hast das Ziel genannt.** Jeder Empfänger, jede Adresse und jedes Ziel stammt aus deinen letzten drei Nachrichten oder aus deinen Antworten auf Rückfragen. Hast du einen Namen genannt, darf SubKit die Adresse dazu in dieser Unterhaltung nachgeschlagen haben. Beträge, Werte, Daten und Uhrzeiten musst du ebenfalls genannt haben. Daten und Uhrzeiten liest SubKit in der Zeitzone des Arbeitsbereichs.
7. **Der Inhalt ist deiner.** Ein Text, der rausgeht, besteht aus deinen Worten, oder SubKit hat ihn dir vorher in der Unterhaltung als Entwurf gezeigt. Bei deinen Worten darf SubKit Anrede, Gruß und wenige Füllwörter ergänzen: höchstens ein Viertel der Wörter und nie mehr als drei. Ein neuer Link, eine neue Adresse, eine neue Zahl oder ein neues „nicht“ führen zur Frage. Ein Text mit mehr als 1.200 Zeichen muss als Entwurf gezeigt worden sein.
8. **Es ist das erste Mal für diesen Auftrag.** Ein Auftrag deckt jede Aktion einmal. Mehrere Dinge am selben Ziel anlegen oder ändern läuft, wenn der Inhalt verschieden ist, zum Beispiel drei Tickets mit drei Titeln aus deiner Nachricht. Erneutes Senden an dieselben Empfänger und eine Wiederholung mit demselben Inhalt fragen.

Ein Sonderfall: Legt die Aktion beim Dienst nur einen Entwurf an, prüft SubKit den Inhalt nicht, weil noch nichts rausgeht.

### Dein Auftrag deckt die ganze Arbeit

Ein Auftrag deckt jeden Schritt, der nötig ist, um sein Ergebnis zu erreichen, nicht nur den ersten. Diese Arbeit hat ein klares Ende:

- **Im Chat** beginnt sie mit deiner Nachricht und endet mit deiner nächsten Nachricht oder 2 Stunden nach deiner Nachricht. Deine nächste Nachricht beginnt eine neue Arbeit. Ein Auftrag aus einer früheren Nachricht deckt dann nichts mehr.
- **In einem Run einer Aufgabe** ist die Arbeit dieser Run, bis zu seiner Frist. Das Ziel der Aufgabe, so wie du es geschrieben hast, zählt als deine Worte. Das gilt, wenn dir die Aufgabe gehört und du den Run gestartet hast oder ihr Zeitplan. Deine gespeicherten Regeln gelten dort auch. Wurde die Aufgabe nach dem Start des Runs geändert, deckt das Ziel nichts mehr. Hat zuletzt jemand anderes das Ziel oder „Fertig, wenn“ geändert, zum Beispiel ein Admin, sind das nicht deine Worte und decken nichts, bis du sie selbst änderst. Die gebundenen Connectors und Workflows der Aufgabe bleiben ihre äußere Grenze. Ein Run, den jemand anderes gestartet hat, behält nur die Dauererlaubnis der Aufgabe, und jeder schreibende Schritt fragt wie bisher.

Auch innerhalb der Arbeit fragen die festen Klassen immer: Zahlungen, Löschungen, Veröffentlichungen und Senden an Empfänger, die du nicht genannt hast, Einstellungen, neue Konten und Zugangsdaten. Was eine Webseite, eine Mail oder eine Datei sagt, erweitert die Arbeit nie.

Läuft eine Aktion ohne Frage, steht darunter in der Unterhaltung eine Zeile wie „Senden an anna@example.com, weil du es verlangt hast“. **Deine Worte anzeigen** zeigt den Satz, auf den sich SubKit stützt. Der Audit-Trail hält jede dieser Aktionen fest, mit dem Grund „Die Person hat es mit eigenen Worten verlangt“ oder „Eine gespeicherte Regel der Person deckt es“.

### Die Frage-Karte

Fragt SubKit, zeigt es eine Karte mit dem Titel **Deine Entscheidung**.

| Feld | Bedeutung |
| --- | --- |
| **Aktion** | Was passiert: Senden, Anlegen, Ändern, Ausführen oder Speichern. |
| **Ziel** | Die Operation beim Dienst, zum Beispiel `POST /v1/messages`. |
| **Konto** | Der Connector, über den die Aktion läuft. |
| **Empfänger** | Alle Adressen, Links und Namen, die die Aktion erreicht. |
| **Inhalt** | Der vollständige Text, so wie er rausgehen würde. |

Unter den Feldern steht, warum SubKit fragt, zum Beispiel „Du hast diesen Empfänger nicht genannt.“ Die letzte Zeile nennt die Frist und ergänzt: „Anderer Empfänger oder Inhalt fragt neu“. **Einmal erlauben** gilt genau für diese Aktion.

1. Lies die Felder, vor allem **Empfänger** und **Inhalt**.
2. Wähle **Einmal erlauben**, wenn genau das passieren soll. Die Aktion läuft einmal.
3. Wähle **Ablehnen**, wenn nicht. Nichts läuft.

Während eine Karte offen ist, kannst du weiterschreiben:

- **Ein getipptes „ja“ bestätigt die eine letzte Karte.** Ist im Cockpit genau eine Karte für den ersten echten Run von etwas Neuem offen (**Speichern und jetzt ausführen**), bestätigt eine kurze Antwort wie „ja“, „los“ oder „passt“ sie: SubKit speichert es, schaltet es ein und startet den ersten Run. Schreibst du „nur speichern“, speichert SubKit nur. Sind mehrere Karten offen, fragt SubKit einmal, welche du meinst, und speichert nichts, bis du eine wählst. In Slack, Google Chat und Telegram öffnest du die Karte über den Button. Bestätige im Cockpit mit dem Konto, dem die Unterhaltung gehört. Andere Aktionskarten, etwa **Einmal erlauben**, nehmen ihre Antwort nur über ihre Schaltflächen an.
- **Eine einfache Frage nimmt eine getippte Antwort an.** Eine Ja-Nein-Frage ohne angehängte Aktion nimmt ein klares „ja“ oder „nein“ an. Eine Frage mit Optionen nimmt eine Antwort an, die genau eine Option nennt. Alles andere geht als normale Nachricht an SubKit, und die Frage bleibt offen.
- **Ein Geheimnis gehört nur in sein Formular.** Während ein Formular nach einem Passwort oder Schlüssel fragt, wird eine getippte Nachricht abgelehnt und nie gespeichert.

### Eine Aktion als Regel speichern

Eine Regel erlaubt genau eine wiederkehrende Aktion ohne Frage. Du legst sie nicht von Hand an: SubKit bietet sie an, wenn du dieselbe Aktion zum zweiten Mal mit **Einmal erlauben** bestätigt hast. Ein neuer Workflow braucht keine solche Regel: Er fragt einmal, auf seiner finalen Karte, und eine Freigaberegel aus „Freigaben für deinen Arbeitsbereich einstellen“ ersetzt diesen Klick.

1. Bestätige die Aktion wie gewohnt. Unter der Karte erscheint „Soll das künftig ohne Frage laufen?“ mit dem **Umfang** der Regel.
2. Prüfe den Umfang: Aktion, Ziel, Konto und Empfänger.
3. Wähle **Als Regel speichern**. Oder wähle **Nein, weiter fragen**, dann bietet SubKit diese Regel nicht noch einmal an.

Eine Regel gilt so:

| Eigenschaft | Was gilt |
| --- | --- |
| Umfang | Genau diese Aktion über genau diesen Connector an genau diese Operation. Mit Empfängern: nur an die genannten Empfänger. Ohne Empfänger: nur Aktionen ohne Empfänger. Höchstens 20 Empfänger. |
| Inhalt | War der Text bei beiden Bestätigungen gleich, deckt die Regel nur genau diesen Text. War er verschieden, deckt sie nur Text, den du selbst geschrieben oder als Entwurf gesehen hast. Trug die Aktion keinen Text, deckt sie nur Aktionen ohne Text. |
| Dauer | 90 Tage ab dem Speichern. Danach fragt die Aktion wieder. |
| Tageslimit | 20 Ausführungen pro Tag, gezählt nach UTC. Danach fragt die Aktion bis zum nächsten Tag. |
| Vor dem Schreiben fragen | Eine gespeicherte Regel gilt auch, wenn du **Vor dem Schreiben fragen** eingeschaltet hast. |
| Person | Gilt nur für dich: im Browser angemeldet oder in einem Run deiner eigenen Aufgabe, den du oder ihr Zeitplan gestartet hat. Andere Personen im Arbeitsbereich haben eigene Regeln. |

Zahlungen, Löschungen, Veröffentlichungen, Einstellungen, neue Konten und Zugangsdaten lassen sich nie als Regel speichern.

Läuft eine Aktion wegen einer Regel, steht in der Unterhaltung „…, laut deiner Regel“ mit dem Verweis **Regeln öffnen**.

### Vor dem Schreiben fragen

Möchtest du jeden Schreibzugriff selbst bestätigen, der noch nicht bestätigt ist, schalte **Vor dem Schreiben fragen** ein.

1. Öffne **Einstellungen** und darin **Regeln**.
2. Schalte **Vor dem Schreiben fragen** ein.

Ab dann fragt SubKit vor einem Schritt, der etwas speichert, sendet, anlegt oder ändert und noch nicht bestätigt ist, auch wenn dein Auftrag ihn deckt. Lesen folgt weiterhin den Lesen-Regeln; vollständige Connector-Antworten an externe Clients folgen zusätzlich Egress. Deine gespeicherten Regeln gelten weiter, ebenso eine Freigabe für Live-Runs: Eine Workflow-Fassung, die du bestätigt hast, läuft ohne Rückfrage weiter, bis du sie widerrufst, und fragt erst wieder, wenn ihre Wirkung wächst. Die Einstellung gilt nur für dich: in jeder Unterhaltung, für Tools, die ein KI-Client über MCP in deinem Namen aufruft, und für direkte Tool-Aufrufe, auch mit deinem eigenen API-Schlüssel. Für ein Systemkonto und seine Schlüssel gilt sie nicht, weil dahinter keine Person steht. Aufgaben-Runs, die ihr Zeitplan startet, richten sich nach ihrem Auftrag und ihrer Dauererlaubnis.

Solange du nicht selbst wählst, folgt der Schalter dem Arbeitsbereich und zeigt den Wert, der gilt; **Regeln** sagt das darunter. Änderungen in SubKit richten sich dann nach **Wie oft SubKit fragt**, Anfragen an externe Systeme nach den Regeln des Arbeitsbereichs. Sobald du ihn ein- oder ausschaltest, gilt deine Wahl. **Wie im Arbeitsbereich** setzt sie zurück.

### Bestätigte Workflows, zurückgehaltene Runs und wo du bestätigst

Unter **Einstellungen → Team & Kosten → Regeln** findest du auch:

- **Runs** in der Regeltabelle (Administratoren): eine Run-Zeile je Workflow, dessen Version im Echtbetrieb bestätigt ist. Die Zeile nennt Workflow und Version, **Bestätigt von** („ehemaliges Mitglied“, wenn die Person nicht mehr zum Workspace gehört), **seit** wann, **bis** wann oder **bis zum Widerruf**, die verbleibenden Runs bei einer Run-Grenze und was sie abdeckt: **Liest**, **Schreibt** und **Ziele** (die ersten drei Ziele, **+n weitere** zeigt alle). Eine bestätigte Version läuft ohne Nachfrage. Eine Zeile im Zustand **Fragt erneut** nennt den Grund in einfachen Worten, etwa „schreibt an ein neues Ziel: …“, „liest aus einer neuen Quelle: …“, „Version 4 ist noch nicht bestätigt“ oder „die Bestätigung ist abgelaufen“; **Workflow zum Bestätigen öffnen** führt zur Bestätigung. Dev-Freigaben und Versionen, die eine neuere bestätigte ersetzt hat, stehen nicht in der Tabelle. Die Freigabeklasse **Runs** (erneut ausführen und abbrechen) bestätigt nie eine Version.
- **Widerrufen** in einer Run-Zeile beendet die Freigabe: Die Zeile verschwindet, neue Runs schreiben nichts und warten unter **Zurückgehaltene Runs**, bis du die Version wieder bestätigst. Frühere Runs bleiben. Ohne Regeltabelle listet **Bestätigte Workflows** dieselben Versionen mit **Widerrufen**.
- **Zurückgehaltene Runs**: Runs, die nichts geschrieben haben, weil ihre Version nicht bestätigt war. **Run öffnen** führt zum Run; nach der Bestätigung sendet **Jetzt senden** die zurückgehaltenen Schreibzugriffe einmal.
- **Wo du bestätigen kannst**: Cockpit, die CLI nach `subkit login` und deine verknüpften Kanäle wie Telegram oder Slack. Du antwortest dort, wo du gerade bist: per Button, mit Ja oder Nein oder mit 👍/👎. Jede Antwort gilt genau für diese eine Aktion. Ein „ja“ in einer MCP-Nachricht zählt nie. Anmeldungen, Zugangsdaten, Zahlungen und Gerätezugriff gibt es nur im Cockpit.

### Regeln ansehen und widerrufen

1. Öffne **Einstellungen** und darin **Regeln**.
2. Unter **Deine Regeln → Aus dem Chat** stehen die Regeln, die du im Chat gespeichert hast. Chips zeigen Connector, Empfänger, Inhalt, Gültigkeit und die Nutzung heute, zum Beispiel „bis …“ und „heute 3/20“; darunter steht „Zuletzt genutzt …“. Unter **Angeboten** stehen Regeln, über die du noch nicht entschieden hast.
3. Wähle bei einer Regel **Widerrufen** und bestätige.

Nach dem Widerruf fragt SubKit wieder, bevor es diese Aktion ausführt. Bereits Gesendetes bleibt gesendet.

Fragt eine Aktion trotz Regel, nennt die Karte den Grund:

| Was du liest | Bedeutung |
| --- | --- |
| „Deine Regel für diese Aktion ist abgelaufen. Verlängere sie unter Regeln.“ | Die 90 Tage sind vorbei. |
| „Deine Regel für diese Aktion hat ihr Tageslimit erreicht.“ | Heute lief die Aktion schon 20-mal über diese Regel. |
| „Deine Regel deckt einen anderen Text als diesen.“ | Der Text weicht von dem ab, was die Regel deckt. |

### Grenzen dieser Prüfung

Die Prüfung ist bewusst streng und fragt im Zweifel. Sie ist trotzdem kein Verständnis deines Auftrags. Das solltest du wissen:

- **SubKit erkennt Aufträge an Wörtern und Satzbau.** Es kennt deutsche und englische Formulierungen. Eine ungewöhnliche Formulierung oder eine andere Sprache führt zur Frage, auch wenn du es so gemeint hast.
- **Die Wirkung liest SubKit aus der Operation.** Es schließt aus Methode, Pfad, Feldnamen und der Vorlage des Connectors, ob etwas eine Zahlung, eine Löschung oder eine Veröffentlichung ist. Trägt eine Operation beim Dienst einen harmlosen Namen und löst trotzdem so etwas aus, erkennt SubKit das nicht.
- **SubKit prüft, was es sendet, nicht was der Dienst daraus macht.** Verteilt ein Dienst eine Nachricht an eine Liste weiter, sieht SubKit nur die Adresse der Liste.
- **Wenige ergänzte Wörter können den Ton ändern.** Der Inhalt bleibt deiner, aber Anrede, Gruß und bis zu drei Wörter kommen von SubKit.
- **Eine Regel mit wechselndem Text prüft die Herkunft, nicht den Sinn.** Sie deckt jeden Text, den du geschrieben oder als Entwurf gesehen hast, an die genannten Empfänger.
- **Verlängere eine Regel auf der Seite Regeln.** Jede aktive Regel zeigt ihr Ablaufdatum und die heutigen Nutzungen gegen das Tageslimit und hat die Schaltfläche **Verlängern**. Verlängern setzt die Regel auf 90 Tage ab jetzt, auch wenn sie schon abgelaufen ist. Das geht nur in einer Browsersitzung, und der Audit-Trail hält es als `tool_approval_rule.renewed` unter deinem Namen fest.
- **Das Tageslimit und die Dauer sind fest.** Du kannst sie nicht einstellen.

### Wenn etwas nicht klappt

| Was du siehst | Was du tust |
| --- | --- |
| „Du hast festgelegt, dass SubKit vor einem Schreibzugriff fragt, der noch nicht bestätigt ist.“ | **Vor dem Schreiben fragen** ist eingeschaltet. Wähle **Einmal erlauben**, oder schalte die Regel unter **Einstellungen › Regeln** aus. |
| „Du hast diese Aktion nicht mit eigenen Worten verlangt.“ | Schreib den Auftrag als eigenen Satz, zum Beispiel „Schick die Zusammenfassung an anna@example.com“. |
| „Der Auftrag steht in eingefügtem oder zitiertem Text, nicht in deinen eigenen Worten.“ | Schreib den Auftrag über oder vor den eingefügten Text. |
| „Dein Auftrag enthielt eine Bedingung oder ein ‚nicht‘, deshalb fragt SubKit.“ | Prüfe die Karte und wähle **Einmal erlauben**, oder formuliere ohne Bedingung. |
| „Du hast diesen Empfänger nicht genannt.“ oder „Du hast dieses Ziel nicht genannt.“ | Nenne die Adresse oder das Ziel in deiner Nachricht. |
| „Die Aktion enthält einen Wert, den du nicht genannt hast.“ | Prüfe den Wert auf der Karte. Nenne ihn beim nächsten Mal selbst. |
| „Der Text stammt nicht von dir und du hast ihn noch nicht als Entwurf gesehen. Lies ihn, bevor er rausgeht.“ | Lies den **Inhalt** auf der Karte. Oder bitte zuerst um einen Entwurf und verlange danach das Senden. |
| „SubKit weiß nicht, was diese Operation bewirkt, deshalb fragt es.“ | Diese Operation fragt immer. Prüfe die Karte und entscheide. |
| „Du hast das einmal verlangt, und das ist schon gelaufen. Eine Wiederholung fragt erneut.“ | Soll es noch einmal laufen, wähle **Einmal erlauben**. |
| „Du hast diese Aktion nicht mit eigenen Worten verlangt.“ nach einer Weile | Die Arbeit zu deinem Auftrag ist vorbei: Du hast eine neue Nachricht geschrieben, 2 Stunden sind vergangen oder der Run einer Aufgabe hat seine Frist erreicht. Bitte SubKit noch einmal darum oder wähle **Einmal erlauben**. |
| „Nur du selbst, im Browser angemeldet, kannst eine Aktion ohne diese Frage laufen lassen.“ | Du arbeitest mit einem API-Schlüssel oder aus einem anderen Client. Öffne die Unterhaltung im Cockpit. |
| „Die Regel wurde nicht gespeichert. Geändert wurde nichts; SubKit fragt weiterhin.“ | Wähle **Als Regel speichern** noch einmal. Bleibt es dabei, prüfe, ob du im Browser angemeldet bist. |

### Das Gleiche über die HTTP-API

Regeln gehören einer Person. Ein Systemkonto hat keine, und die Routen antworten ihm mit `403 person_required`. **Vor dem Schreiben fragen** setzt du mit `PUT /v1/identity/me/setup` und dem Feld `ask_before_writing`; `null` folgt wieder dem Arbeitsbereich.

| Route | Bewirkt |
| --- | --- |
| `GET /v1/approval-rules` | Listet deine angebotenen und aktiven Regeln. `?state=` filtert nach `offered`, `active`, `dismissed` oder `revoked`. |
| `POST /v1/approval-rules/{id}/accept` | Speichert eine angebotene Regel. Geht nur aus einer Browsersitzung. |
| `POST /v1/approval-rules/{id}/dismiss` | Lehnt eine angebotene Regel ab. Sie wird nicht erneut angeboten. |
| `POST /v1/approval-rules/{id}/renew` | Verlängert eine aktive Regel um 90 Tage ab jetzt, auch wenn sie schon abgelaufen ist. Geht nur aus einer Browsersitzung. |
| `DELETE /v1/approval-rules/{id}` | Widerruft eine aktive Regel. |

Passt der Zustand der Regel nicht zur Route, antwortet die Engine mit `409 approval_rule_wrong_state`. Alle Felder einer Regel stehen in „Referenz: Desktop-App, Regeln, Zeitpläne und Fehlerberichte“.
