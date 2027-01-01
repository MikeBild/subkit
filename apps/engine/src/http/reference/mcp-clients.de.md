---
slug: mcp-clients
summary: Lass einen KI-Client wie Claude Code deine Workflows finden und starten.
order: 2
section: work
audience: public
---
## KI-Clients per MCP anbinden

Dieses Kapitel ist für alle, die SubKit aus einem KI-Client wie Claude, ChatGPT, Cursor oder Codex heraus nutzen wollen.
Du trägst deine Engine dort einmal als Server ein und meldest dich an.
Danach findet und startet der Client deine Workflows, mit deinen Rechten und mit einem Eintrag im Verlauf.

### Externe MCP Apps

Externe MCP Apps sind standardmäßig deaktiviert. Ein Connector-Administrator kann sie pro Remote-Tool mit `mcp.apps.enabled: true` und einer Bindung aus Remote-`tool`, exakter `ui://`-`resource_uri` und SHA-256-Prüfsumme des exakten HTML-Dokuments (`sha256:<hex>`) freigeben. Beim Anzeigen müssen Konfiguration, die aktuelle Tool-Deklaration `_meta.ui.resourceUri` und die Prüfsumme des geladenen Dokuments übereinstimmen. Zulässig sind nur text/html (oder der MCP-Apps-HTML-MIME-Type) bis 512 KiB.

Das Cockpit lädt eine gebundene App ausschließlich für einen erfolgreichen auslösenden Tool-Call über `GET /v1/conversations/{conversation_id}/mcp-apps/{tool_call_id}`. Der Aufrufer braucht Leserecht für Unterhaltung und Connector. Die Antwort enthält nur dessen eigenes Ergebnis und die gebundene Ressource; Tools oder andere Unterhaltungsdaten werden nicht automatisch weitergereicht.

SubKit ist für Claude Code, Codex, Cursor und andere KI-Clients ein MCP-Server: Jeder freigegebene Workflow ist dort ein Tool, dazu Connectors, Wissen und Skills – mit den Rechten des Zugangs, keinem darüber hinaus. Schreibende Aktionen können eine Einmalfreigabe anfordern. Für einen angebundenen MCP-Server kann ein Administrator im jeweiligen Arbeitsbereich einstellen, welche Tools eine Rückfrage brauchen.

SubKit Desktop zeigt die freigegebene App in einem isolierten Rahmen beim zugehörigen Tool-Aufruf. Im Webbrowser zeigt das Cockpit das native Tool-Ergebnis. Beide Ansichten behalten die Reihenfolge der Aufrufe bei, auch wenn Tools in anderer Reihenfolge fertig werden.

### Was diese MCP-Verbindung bereitstellt

Die HTTP-Adresse akzeptiert die MCP-Revision `2026-07-28`. Sie stellt Tools, Prompts, Ressourcen mit Abonnements und Completion bereit. Eine Unterhaltung, die länger dauert, kann eine MCP-Task zurückgeben. Der Client liest ihren Zustand mit `tasks/get`, sendet eine ausstehende Antwort mit `tasks/update` und kann sie mit `tasks/cancel` stoppen. Eine abgeschlossene Task enthält ihr Endergebnis.

Vor der Anmeldung kann ein Client oder Administrator öffentliche Verbindungsmetadaten unter `https://<deine-engine>/mcp/server-card` lesen. Sie nennen den Server und seine HTTP-Adresse. Tools oder Ressourcen eines Arbeitsbereichs gibt sie nie preis.

Braucht SubKit eine Angabe, bevor es weiterarbeiten kann, fragt es über MCP-Elicitation nach, wenn der Client ein Formular oder eine URL unterstützt. Andernfalls sagt das Ergebnis, wo du im Cockpit weiterarbeitest.

Eine MCP-Task ist der Protokolleintrag für einen einzelnen Aufruf einer Unterhaltung. Sie unterscheidet sich von einer SubKit-Aufgabe, die ein gespeichertes Ziel mit eigenen Runs und einem Zeitplan ist.

SubKit veröffentlicht einen aktiven Skill eines Arbeitsbereichs über Skills over MCP nur, wenn jemand ihn ausdrücklich für die MCP-Veröffentlichung markiert hat. Ein Client sieht nur Skills, die er lesen darf, mit der aktuellen Version und ihren unterstützenden Dateien. Ein Host mit MCP Apps kann das Ergebnis von `get_execution` in der Ergebniskarte aus dem Cockpit anzeigen. Ein Client kann über `execution.finished` das Ende eines für ihn lesbaren Runs abfragen. Die erste Abfrage verwendet einen Null-Cursor. Für jede weitere Abfrage übergibt der Client den zuletzt empfangenen Cursor.

`subkit skills discover-mcp <connector-id>` und `POST /v1/skills/discover-mcp` importieren ausschließlich SDK-verifizierte statische Remote-Skills als inaktive, prüfbare Entwürfe. Derselbe Paket-Hash erzeugt bei einer Wiederholung keinen zweiten Entwurf. Die Discovery veröffentlicht einen Remote-Skill niemals automatisch.

### Experimenteller CSV-Datei-Pilot

Für `ingest_csv_file` muss der Client bei seiner Anfrage über MCP HTTP (2026-07-28) die Extension `io.modelcontextprotocol/files` ankündigen. Der Zugang benötigt den Scope `mcp:admin` und die Berechtigung `file:write`. Die Engine muss Schreibzugriffe erlauben. Das Tool nimmt eine eingebettete CSV-Datei (`text/csv`, maximal 5 MiB) entgegen, prüft Größe und SHA-256-Digest und speichert sie über die reguläre Dateiannahme mit Scan.

Externe MCP-Connectoren erhalten eine CSV erst, wenn ein Administrator bei diesem Connector `mcp.files_pilot: true` setzt und der Remote-Handshake `io.modelcontextprotocol/files` ankündigt. Ein Workflow verwendet die lokale Referenzform `{ "$subkit_file_id": "<file-id>" }`; SubKit verlangt `file:read`, eine aktive mandantenlokale CSV und ein in der Manifestbeschreibung dieses Remote-Tools ausdrücklich mit `x-mcp-file` für `text/csv` markiertes Argument. Nur dieses deklarierte Argument wird durch ein eingebettetes, digest-gebundenes FileInput ersetzt. Andere Typen, unmarkierte Argumente und beliebige Upload-Ziele werden abgelehnt.

### Was du brauchst

- Die MCP-Adresse deiner Engine. Jede Engine hat genau eine:

  ```text
  https://<deine-engine>/mcp
  ```

  In SubKit Cloud ist das `https://subkit-cloud.mikebild.dev/mcp`, immer ohne `/cockpit`.
  Deine eigene Engine-Adresse kann HTTPS oder HTTP nutzen.
- Ein Konto, dessen Rolle MCP-Zugriff erlaubt. Ohne dieses Recht endet die Anmeldung mit `access_denied`.
- Einen KI-Client, der entfernte MCP-Server über HTTP unterstützt. Kann er nur lokale Server starten, siehe „Mit API-Schlüssel verbinden“.

### Anmeldung wählen

| Weg | Wann | Was du tust |
| --- | --- | --- |
| **Browser-Anmeldung (OAuth)** | SubKit Cloud und Engines mit Anmeldeanbieter | Adresse eintragen. Der Client öffnet deinen Browser, dort meldest du dich an und stimmst zu. In der Cloud wählst du **Mit Konto anmelden**. |
| **API-Schlüssel** | Clients, die einen Schlüssel nutzen, und Engines ohne Anmeldeanbieter | Einen Schlüssel als Bearer-Token in den Client eintragen. |

Nimm die Browser-Anmeldung, wenn du kannst. Du kopierst keinen Schlüssel, siehst auf einer Zustimmungsseite, was der Client darf, und der Zugang erneuert sich selbst.
Ein API-Schlüssel dagegen ist ein langlebiger Zugang, der auf deinem Rechner liegt.

### Mit Browser-Anmeldung verbinden

1. Füge in deinem Client einen entfernten MCP-Server mit der Adresse `https://<deine-engine>/mcp` hinzu und nenne ihn `subkit`.
2. Melde dich in dem Browserfenster, das der Client öffnet, so an wie im Cockpit.
3. Prüfe auf der Seite **Zugriff erlauben**, welcher Client auf welchen Arbeitsbereich zugreifen will.
4. Hake an, was der Client darf. **Lesen** ist immer an.
5. Wähle **Erlauben**. Der Browser kehrt zu deinem Client zurück.

Wo du den Server einträgst, hängt vom Client ab:

- **claude.ai:** in den Einstellungen für Connectors. Füge einen eigenen Connector mit der Adresse hinzu.
- **Claude Code:**

  ```bash
  claude mcp add --transport http --scope user subkit https://<deine-engine>/mcp
  ```

  Führe danach in Claude Code `/mcp` aus und wähle `subkit`, um dich anzumelden.
- **ChatGPT und Cursor:** in den MCP- oder Connector-Einstellungen des Clients.

Menünamen ändern sich zwischen Client-Versionen. Sieht ein Schritt anders aus, folge der Anleitung deines Clients für entfernte MCP-Server.

### Mit API-Schlüssel verbinden

1. Öffne im Cockpit **API-Zugang** und erstelle einen Schlüssel. Die Vorlage **Ausführen** passt für die meisten Clients.
2. Lege den Schlüssel in einer Umgebungsvariable ab, nicht in einer Datei, die du teilst:

   ```bash
   export SUBKIT_API_KEY=<dein-schluessel>
   ```

3. Trage den Server mit dem passenden Befehl in deinem Client ein.

Claude Code:

```bash
claude mcp add --transport http --scope user subkit https://<deine-engine>/mcp --header "Authorization: Bearer ${SUBKIT_API_KEY}"
```

Codex:

```bash
codex mcp add subkit --url https://<deine-engine>/mcp --bearer-token-env-var SUBKIT_API_KEY
```

Andere Clients schicken bei jeder Anfrage den Header `Authorization: Bearer <dein-schluessel>` mit.

Kann dein Client nur lokale MCP-Server starten, führe `subkit mcp` auf dem angemeldeten Rechner aus. Im Standardmodus bietet es fünf lokale Tools: einen Verbindungstest und vier Tools für Unterhaltungen mit SubKit. Workflows, Connectors und Wissen erreicht dein Client über die Adresse `/mcp` deiner Engine.

Nutze `subkit mcp --engine-tools`, wenn dieser Client den vollständigen MCP-Katalog der aktiven Engine über stdio braucht. Der Befehl ist eine direkte Brücke zur Adresse `/mcp` des angemeldeten Profils. Er hat damit dieselben Rechte und Tools wie dieses Profil. Lass den Befehl laufen, solange der Client verbunden ist.

Ein Schlüssel ohne MCP-Scope verbindet im Modus **Lesen**.
Soll der Client auch bauen dürfen, ergänzt du `mcp:authoring` in `--scopes`, wenn du den Schlüssel mit `subkit apikeys create` anlegst.

### Die Verbindung prüfen

1. Prüfe, ob die Engine antwortet:

   ```bash
   curl https://<deine-engine>/.well-known/oauth-protected-resource
   ```

   Die Antwort nennt die MCP-Adresse und die angebotenen Scopes:

   ```json
   {
     "resource": "https://<deine-engine>/mcp",
     "authorization_servers": ["https://<deine-engine>"],
     "scopes_supported": ["mcp:read", "mcp:authoring", "mcp:admin", "metrics:read"]
   }
   ```

2. Bitte deinen Client: „Ruf das SubKit-Tool whoami auf.“ Die Antwort nennt dein Konto, deinen Arbeitsbereich und deine Scopes.
3. Bitte: „Such einen Workflow in SubKit.“ Der Client ruft `find_workflow` auf und listet die Treffer.

Klappen alle drei, ist der Client verbunden.

### Was der Client darf

Ein Scope ist die Stufe, die du dem Client beim Verbinden gibst. Er bestimmt, welche Tools der Client überhaupt sieht.
Deine Rolle begrenzt trotzdem jeden einzelnen Aufruf. Ein Scope gibt dem Client nie mehr, als du selbst darfst.

| Auf der Zugriffsseite | Scope | Der Client kann |
| --- | --- | --- |
| **Lesen** | `mcp:read` | Workflows, Runs, Connectors, Wissen und Aufgaben lesen, gespeicherte Workflows starten und ihre Runs abbrechen sowie Aufgaben starten, abbrechen, pausieren und fortsetzen. |
| **Bearbeiten** | `mcp:authoring` | Zusätzlich Workflows und Connectors in einer geführten Unterhaltung bauen und Aufgaben anlegen und ändern. |
| **Verwalten** | `mcp:admin` | Zusätzlich im Arbeitsbereich anlegen, ändern und löschen. |
| **Betriebszähler** | `metrics:read` | Die Betriebszähler lesen, sonst nichts. |

- Die Zugriffsseite bietet nur an, was deine Rolle erlaubt.
- Ein Schlüssel mit `*` enthält kein Bearbeiten. Dafür braucht es bewusst `mcp:authoring`.
- Eine Engine mit `mcp.read_only` blendet alle schreibenden Tools aus, auch mit `mcp:admin`.

### Lesen, ausführen, schreiben

- **Nachschlagen** läuft sofort. Vollständige Connector-Lesezugriffe folgen zusätzlich Egress, siehe unten. Beispiele: `find_workflow`, `get_execution`, `search_knowledge`.
- **Ausführen** startet einen gespeicherten Workflow, etwa mit `run_workflow` oder einem `wf_<slug>`-Tool.
  Ein kurzer Run antwortet sofort. Ein langer Run antwortet mit einer `execution_id`, die der Client mit `get_execution` verfolgt.
- **Schreiben** verändert etwas: eine E-Mail senden, Daten ändern, den Arbeitsbereich ändern.
- **Pakete** bringen die eigenen Ressourcen deines Arbeitsbereichs mit `export_tenant_package`, `preview_package_import` und `apply_package_import` auf eine andere Engine.
  Sie fragen vorher nach einer Bestätigung. Ein Import legt nur Entwürfe und Vorschläge an.

Schreiben braucht immer einen Menschen, und zwar an zwei Stellen:

- **Schreiben in einem Workflow:** Ein Workflow schreibt erst wirklich, wenn eine Person ihn im Cockpit freigegeben hat. Ohne Freigabe ist der Run ein Probe-Run: Schreibzugriffe werden zurückgehalten, nichts wird gesendet.
  Eine neue Version braucht keine neue Freigabe, solange sie nicht mehr Systeme, Adressen oder Schreibrechte anfasst als die freigegebene. Greift sie weiter, fragt SubKit erneut und nennt den Unterschied. Über MCP enthält `needs_confirm` dann `authority_change` mit der Version, der Umgebung und jedem hinzugekommenen System, jeder Adresse und jedem Schreibrecht in `growth`; die Freigabeseite listet dieselben Ergänzungen und zeigt jede neue Adresse vollständig neben dem Namen ihrer Verbindung, ohne Zugangsdaten und Abfragewerte.
  Im Chat fragt SubKit mit **Vor dem Schreiben fragen** vor jedem Schreiben, außer es gibt eine Freigabe, die genau diesen Run deckt: dieselbe Version, dieselbe Umgebung, noch gültig und mit unveränderter Wirkung. Ein Run, der Daten aus einem früheren Run weitergibt, fragt immer, ebenso eine Unterhaltung, der du gesagt hast, jeden Start zu bestätigen.
- **Schreibende Tools im Client:** Ein schreibendes Tool hält an und liefert einen Link.
  Öffne ihn, melde dich an, prüfe, was passieren wird, und wähle **Einmal erlauben** oder **Ablehnen**.
  Erst danach kann der Client den Aufruf mit `confirm_tool_call` abschließen.

Die KI kann nichts selbst freigeben oder erlauben. Auch der Link allein erlaubt nichts.

### Vollständige Connector-Antworten an externe Clients (Egress)

**Egress** bedeutet, dass vollständige Konnektor-Daten SubKit an einen MCP-Client oder einen Aufrufer mit API-Key verlassen. Ein lesender `call_connector`-Aufruf mit `response_mode: "full"` folgt sowohl seiner Lesen-Regel als auch seiner Egress-Regel. Beide müssen den Aufruf erlauben, damit Daten ohne Rückfrage zurückkommen. `shape` und `sample` geben keine vollständigen Werte frei.

Egress steht in jedem Arbeitsbereich standardmäßig auf **Fragen**, auch in bestehenden Arbeitsbereichen und für Connectoren, die noch nicht in operative Regeln übernommen wurden. Ein Administrator ändert Egress unter **Einstellungen → Team & Kosten → Regeln** für den Arbeitsbereich, einen Treiber, einen Connector oder eine Aktion. Die genaueste passende Egress-Regel gilt; eine operative Erlaubnis überschreibt keine Egress-Rückfrage. Änderungen werden protokolliert.

Ein vollständiger Lesezugriff in einer Cockpit-Unterhaltung oder einem Aufgabenlauf folgt Lesen, unabhängig von Egress. Der Schalter **Änderungen an SubKit über KI-Clients ohne Rückfrage erlauben** gilt nicht für Connector-Lesezugriffe. Workflow-Versionsfreigaben und ihr Widerruf, **Vor dem Schreiben fragen**, Zugangsdaten in Eingaben und die Prüfung der Weitergabe von Ausführungsdaten bleiben unverändert.

Fragt Egress nach, enthält `needs_confirm` einen `reason` mit `class: "egress"`, `rule_id`, `scope` und `change_url`. Öffne `change_url`, um die entscheidende Zeile unter Regeln zu finden. Entfällt eine Rückfrage durch eine Regel, hält `tool_policy.confirmation_skipped` die Klasse, Regel-ID und handelnde Person fest. Um eine Egress-Erlaubnis zu widerrufen, ändere oder entferne ihre Zeile und prüfe die geerbte Einstellung; der nächste Aufruf folgt der daraus entstehenden Regel.

### Dateien und große Dokumente in Connector-Antworten

Eine Connector-Antwort kann eine Datei enthalten: einen PDF-Download oder einen Anhang, den eine JSON-API wie Gmail als Base64-Text liefert. Mit `response_mode: "full"` legt SubKit jede Datei einmal unter Dateien ab und setzt statt der Bytes einen Verweis in die Antwort. Der Verweis nennt `$file`, `filename`, `content_type`, `size_bytes` und `sha256`; das Ergebnis listet die Dateien zusätzlich unter `files`. Die Größe des Anhangs spielt dafür keine Rolle; die Antwortgrenze `connectors.http.max_response_bytes` (standardmäßig 100 MB) schützt weiterhin den Speicher der Engine.

Den Text liest du mit `read_file`. Es zieht den Text aus PDF-, Word-, PowerPoint- und Excel-Dateien und liefert ihn in Teilen: Gib `offset` (oder bei PDFs `page`) an und lies mit `next_offset` weiter, bis es `null` ist. Die Textextraktion liest Dateien bis 32 MB; bei größeren Dateien nennt der Fehler die Größe und verweist auf `download_file`. `read_file` braucht die Berechtigung `file:read` und folgt Egress: Eine Datei aus einer Konnektor-Antwort folgt der Egress-Regel dieses Konnektors, jede andere Datei der Egress-Regel des Arbeitsbereichs.

Für die Originaldatei rufst du `download_file` mit der `$file`-Referenz auf: bei einem gescannten PDF ohne Textebene (`file_no_text_layer`), einem Bild (`file_not_text`) oder einer Datei über 32 MB. Du bekommst eine `download_url`, die 10 Minuten lang ohne Anmeldung funktioniert; dein AI-Client oder eine Person lädt die Bytes damit einmal herunter. `download_file` braucht `file:read` und folgt derselben Egress-Regel wie `read_file`. Der Link funktioniert nicht mehr, sobald er abläuft, die Datei ersetzt, vom Malware-Scan markiert oder gelöscht wird oder das Konto, das ihn erstellt hat, deaktiviert ist. Das Erstellen protokolliert `file.download_link_created`, jeder Download `file.downloaded` mit derselben `link_id`. SubKit baut den Link aus seiner öffentlichen Adresse (`server.public_base_url`); fehlt sie, antwortet `download_file` mit `download_link_unavailable`.

Die Ressource `file://{id}` prüft dasselbe wie `read_file`. Sie liefert eine Datei bis 8 MB, wenn Egress es erlaubt; fragt Egress nach oder ist die Datei größer, lehnt sie ab und verweist auf `download_file`.

`shape` und `sample` speichern nichts. Sie beschreiben eine Datei unter `binary_content` (Typ und Größe) und sagen dir, dass du den Aufruf mit `response_mode: "full"` wiederholen sollst. So entscheidet weiterhin die Egress-Regel, ob der Inhalt SubKit verlassen darf.

### Aufgaben aus einem KI-Client

Eine Aufgabe ist ein Ziel mit Grenzen, auf das SubKit alleine hinarbeitet. Das Kapitel „Ein Ziel als Aufgabe übergeben“ erklärt sie. Aus einem KI-Client erreichst du Aufgaben mit diesen Tools:

| Tool | Was es tut | Stufe |
| --- | --- | --- |
| `list_tasks`, `find_task`, `get_task` | Die Aufgaben auflisten, durchsuchen und lesen, die du sehen darfst. | **Lesen** |
| `get_task_run` | Den Zustand eines Runs lesen. | **Lesen** |
| `run_task` | Jetzt einen Run starten, als du. Der Aufruf liefert den Run und wartet nicht auf das Ergebnis. | **Lesen** |
| `abort_task_run` | Einen Run abbrechen, der läuft, wartet oder schläft. | **Lesen** |
| `pause_task`, `resume_task` | Eine Aufgabe pausieren und später fortsetzen. Solange sie pausiert ist, startet kein Run, und ein laufender Run schläft. Die Dauererlaubnis bleibt, wie sie ist. | **Lesen** |
| `save_task` | Eine Aufgabe anlegen oder ändern. Es speichert die Aufgabe nur und startet nichts. | **Bearbeiten** |

Du siehst deine eigenen Aufgaben. Mit der Rolle Admin siehst du alle. `get_attention` listet auch Aufgaben, die auf dich warten.

Was ein Client nicht kann:

- **Die Dauererlaubnis erteilen.** Eine Aufgabe, die alleine starten soll, braucht eine Person, die im Browser im Cockpit angemeldet ist.
- **Die Rückfragen eines Runs beantworten.** Ein Run arbeitet in einer eigenen Unterhaltung im Cockpit. Jedes Aufgaben-Ergebnis enthält `cockpit_path`, die Adresse der Aufgabe dort.
- **Ein Ergebnis bestätigen oder verwerfen.** Das tut nur ein Mensch, der im Browser im Cockpit angemeldet ist.
- **Aufgaben ohne Bearbeiten anlegen oder ändern.** Ohne `mcp:authoring` antwortet `save_task` mit `authoring_scope_required`.

`abort_execution` bricht den Run eines Workflows ab. Schritte, die schon gelaufen sind, werden nicht rückgängig gemacht. Ob diese Tools vorher fragen, bestimmt **Wie oft SubKit fragt**; siehe „Wann SubKit fragt“.

Ein Run, den ein Client startet, hat dieselben Grenzen wie jeder Run: Er nutzt nur, was an die Aufgabe gebunden ist, und alles, was schreibt, fragt vorher einen Menschen, außer eine gültige Freigabe eines gebundenen Workflows deckt es.

### MCP-Server als Connector nutzen

Der umgekehrte Weg: Ein MCP-Server, den dein Team schon nutzt, wird in SubKit ein Connector. Workflows und der Chat rufen dann seine Tools auf.
Jedes Tool fragt vor dem Run nach, es sei denn, der Betreiber hat es einzeln freigeschaltet. Das darf nur, wer den Connector ändern darf; eine normale Bearbeitung des Connectors ändert diese Liste nicht.
`subkit connectors mcp-inspect <id>` zeigt, welche Tools der Server wirklich anbietet. Im Chat oder in deinem KI-Client fragst du nach den Tools des Konnektors; SubKit liest sie mit `inspect_mcp_connector`. Verlangt der Server OAuth-Zugangsdaten, folge „OAuth-Zugangsdaten für externe MCP-Server“.

Bricht die Verbindung ab, nachdem ein Connector-Tool eine Änderung gestartet hat, sendet SubKit diesen Schreibvorgang nicht automatisch ein zweites Mal. Der Run zeigt, dass sein Ergebnis unklar sein kann. Prüfe das Ziel, bevor du selbst erneut startest.

### Wenn etwas nicht klappt

Die Engine liefert diese Meldungen auf Englisch; sie stehen hier deshalb wörtlich.

| Was du siehst | Was du tust |
| --- | --- |
| `401` mit `missing_or_invalid_credentials` | Melde dich neu an, oder prüfe Schlüssel und `Authorization`-Header. |
| Anmeldung endet mit `access_denied` | Deine Rolle hat kein MCP-Recht. Bitte eine Administratorin oder einen Administrator um eine Rolle mit MCP-Zugriff. |
| `403` „Forbidden: invalid Origin header“ | Die Anfrage kam von einer fremden Webseite. Verbinde aus dem Client, nicht aus einer Webseite, und nutze die eigene Adresse der Engine. |
| `403` `product_caller_forbidden` | Das Token gehört zu einem App-Benutzer und hat keinen MCP-Zugang. Nutze die Anmeldung oder den Schlüssel einer Person. |
| `400` „Unsupported protocol version“ | Der Client spricht eine MCP-Version, die die Engine nicht kennt. Aktualisiere den Client. |
| `404` „Session not found“ | Die Sitzung ist abgelaufen, etwa nach einem Engine-Neustart. Verbinde den Server im Client neu. |
| Tools zum Bearbeiten fehlen | Der Zugang hat kein `mcp:authoring`. Melde dich neu an und hake **Bearbeiten** an, oder arbeite mit der subkit-CLI. |
| Neue Tools fehlen nach einem Update | claude.ai behält seine alte Tool-Liste. Entferne den Connector und füge ihn neu hinzu. |
