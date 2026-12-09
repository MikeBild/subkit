---
slug: settings
title: Einstellungen
summary: Schlag jede Einstellung der Engine mit Beschreibung und Standardwert nach.
section: reference
order: 2
audience: public
---
Hier steht jeder Wert der Laufzeitkonfiguration mit Beschreibung und Standardwert. Du änderst ihn mit `subkit settings configure` und `subkit settings set`, über die HTTP- oder MCP-Schnittstelle für Einstellungen oder in der Konfigurationsdatei `subkit.config.json`. Eigene Werte für einen Arbeitsbereich gelten nur bei Einstellungen, die dafür markiert sind (`scope=tenant`). Beim ersten Start kann die Engine KI-Einstellungen aus der Umgebung übernehmen. Danach gelten die gespeicherten Werte. Die Bootstrap-Werte `database.url`, `storage.backend`, `storage.filesystem.root` und `deployment.mode` (aus `SUBKIT_DEPLOYMENT_MODE`) kommen bei jedem Start aus der Umgebung.

## Dateien in einem Ordner statt im Objektspeicher

Auf einem einzelnen Gerät legt die Engine Dateien und ausgelagerte Ergebnisse in einem Ordner ab statt in einem S3-kompatiblen Objektspeicher. Setz dafür vor dem Start zwei Umgebungsvariablen:

| Variable | Einstellung | Wert |
| -------- | ----------- | ---- |
| `OBJECT_STORAGE_BACKEND` | `storage.backend` | `filesystem` (Standard: `s3`) |
| `OBJECT_STORAGE_ROOT` | `storage.filesystem.root` | absoluter Ordner, zum Beispiel `<App-Daten>/local/<Arbeitsbereich>/files` |

Beide Werte gelten nur beim Start. Eine gespeicherte Revision ändert sie nicht, und die Settings-APIs lehnen Änderungen ab. Die Werte unter `storage.object_store` brauchst du in diesem Modus nicht.

- **Prüfung beim Start:** Der übergeordnete Ordner muss existieren. Die Engine legt den Ordner mit Modus `0700` an, setzt einen vorhandenen auf `0700` und prüft, dass sie darin schreiben, lesen, löschen und Hard-Links anlegen kann. Schlägt eine Prüfung fehl, startet die Engine nicht und nennt Grund und Abhilfe (`root_parent_missing`, `root_not_directory`, `root_not_writable`, `root_cross_device`, `root_no_hard_links`).
- **Schreiben:** Jedes Objekt landet erst in einer Zwischendatei, wird auf die Platte geschrieben und dann an seinen Platz verlinkt. Wer liest, sieht das ganze Objekt oder keins. Ein vorhandener Schlüssel wird nie überschrieben. Dateien bekommen Modus `0600`, Ordner `0700`.
- **Schlüssel:** Jedes Segment wird in kleine ASCII-Zeichen übersetzt (`a-z`, `0-9`, `.`, `_`, `-`, alles andere als `%xx`). So bleiben Schlüssel getrennt, die sich nur in Groß- und Kleinschreibung oder Unicode-Form unterscheiden, auch auf Platten ohne Unterscheidung der Schreibweise. Reservierte Windows-Namen sind sicher. `..`, leere Segmente und absolute Schlüssel lehnt die Engine ab, und einem Link aus dem Ordner hinaus folgt sie nie.
- **Sicherung:** Der Ordner ist der ganze Objektspeicher. Kopier ihn zusammen mit dem Datenbank-Dump.
- **Nicht unterstützt:** Netzlaufwerke, Ordner mit Cloud-Sync und Platten ohne Hard-Links wie exFAT.

Name, Zeitzone und Sprache eines Arbeitsbereichs sind keine Laufzeiteinstellungen. Du änderst sie in den Einstellungen unter Arbeitsbereich oder mit `PATCH /v1/identity/workspace`. Die Sprache gilt für Texte, für die keine Person ihre eigene Sprache mitbringt, etwa Gerätenamen und geplante Aufgaben; Standard ist Englisch.

## KI in vier Schritten einrichten

Jede Oberfläche richtet die KI gleich ein: Anbieter verbinden, Modell wählen, Ersatz festlegen, Monatsbudget setzen.

- **Cockpit:** **Einstellungen** › **KI & Modelle**. Die Seite zeigt deine Anbieter, eine durchsuchbare Liste aller Modelle, die deine Schlüssel erreichen, mit dem Preis pro typischer Antwort, den Ersatz und das Monatsbudget. Rollen, eigene Preise und Vorgaben für alle Arbeitsbereiche liegen unter **Erweitert**.
- **CLI:** `subkit ai setup` führt durch die vier Schritte. `subkit ai models` listet alle erreichbaren Modelle mit Preis pro Antwort, `subkit ai use <model> --fallback <model>` speichert die Wahl, `subkit ai budget set <amount|none>` setzt die Grenze in US-Dollar.
- **SubKit Desktop:** **Einstellungen** › dein Server › **KI & Modelle** öffnet dieselbe Cockpit-Seite.
- **API:** `GET /v1/settings/ai/setup` liefert Anbieter, Modelle mit Preisen, die Auswahl, das Budget und den nächsten Schritt; `PUT /v1/settings/ai/selection` speichert Modell und Ersatz.
- **Modellprüfung:** Eine neue Verbindung und ein neu gewähltes Modell bekommen zuerst eine kurze Testanfrage. Antwortet das Modell nicht, nennt die Einrichtung den Grund: `ai_connection_key_rejected`, `ai_connection_quota_exhausted` (kein Guthaben oder Kontingent mehr), `ai_connection_model_not_found`, `ai_connection_timeout` oder `ai_connection_model_refused`, jeweils mit der Begründung des Anbieters. Ein kurzes Rate-Limit gilt als bestanden. Antwortet ein kleineres Modell derselben Verbindung, enthält die Antwort `suggested_model`. Schick es mit `switched_from`, um zu wechseln, oder schick `check: "skip"`, um trotzdem fortzufahren. Nach 20 Sekunden wird die Wahl gespeichert und die Prüfung läuft im Hintergrund weiter. `GET /v1/settings/ai/selection/check` und der Chat zeigen dir das Ergebnis.

Die Modellliste kommt live über den Schlüssel des Anbieters und wird zehn Minuten zwischengespeichert. Gateways wie OpenRouter, Vercel, LiteLLM oder Bifrost zeigen für bekannte Modelle eine Schätzung aus der Preisliste. Anbieter ohne Modellliste, etwa Azure-Deployments, nehmen eine eingetippte Modell- oder Deployment-ID an. Ein Modell ohne bekannten Preis zählt nicht ins Budget; trag seinen Preis unter **Erweitert** oder auf der Seite **Nutzung** ein. Das gewählte Modell antwortet im Chat und übernimmt auch Entwürfe, Hintergrundschritte, Prüfungen und Zusammenfassungen, solange eine Rolle keine eigene Zuordnung hat. Anthropic und OpenAI erlauben Apps anderer Anbieter wie SubKit nicht, ohne ihre Freigabe ein Claude- oder ChatGPT-Abo zu nutzen; SubKit nutzt deshalb einen API-Schlüssel, der nach Verbrauch abgerechnet wird.

## Benannte KI-Verbindungen verwalten

`subkit ai providers` zeigt die verfügbaren Voreinstellungen mit ID, Kategorie und Serveradresse. Mit `subkit ai connections add --preset ollama` speicherst du eine lokale Ollama-Verbindung. Für einen Anbieter wie `--preset groq` fragt SubKit den API-Schlüssel verdeckt ab oder liest ihn von der Standardeingabe. Für einen eigenen Server kannst du etwa `--preset other-openai --base-url https://gateway.example.test/v1 --with-key` angeben. Bei lokalen Servern bezieht sich `localhost` auf den Rechner oder Container, in dem die Engine läuft.

`subkit ai connections list --json` zeigt die Verbindungen deines Arbeitsbereichs. Mit `subkit ai connections add --name "Team-Gateway" --kind openai_compatible --base-url https://gateway.example.test/v1 --with-key` speicherst du eine Verbindung. Gib den API-Key in der verdeckten Eingabe ein oder übergib ihn per Standardeingabe.

`subkit ai connections models <id> --json` fragt die Modellliste der Verbindung ab. Mit `--model <Modell-ID>` siehst du das Kontextfenster und die vom Server gemeldeten Fähigkeiten eines Modells. Bei Ollama kommen diese Angaben aus den nativen Modellmetadaten. Bei OpenRouter werden auch die Preise für Ein- und Ausgabe in USD pro Million Tokens angezeigt. Fehlende Angaben erscheinen als unbekannt. Die Abfrage erzeugt keine Tokens.

Mit `subkit ai connections edit <id> --name "Team"` benennst du eine Verbindung um. `--with-key` ersetzt den Schlüssel, `--remove-key` widerruft ihn. Wenn du mit `--base-url` den Server wechselst oder mit `--default-url` die Anbieteradresse wiederherstellst, ersetze oder entferne dabei einen gespeicherten Schlüssel. Die Engine wechselt den Schlüssel, sobald der neue Schlüssel Zugriff auf einen geschützten Modellkatalog erhält oder OpenRouter ihn über seine Schlüssel-API bestätigt. Schlägt die Prüfung fehl oder fehlt ein geschützter Prüfendpunkt, bleibt der bisherige Schlüssel aktiv.

Den Schlüssel einer mit dem KI-Zugang des Arbeitsbereichs verknüpften Direktverbindung änderst oder widerrufst du unter **KI-Zugang**. Entfernst du die Verbindung, entfallen ihre Modellzuordnungen. Der Schlüssel bleibt im KI-Zugang verfügbar.

Mit `subkit ai connections test <id> --model <Modell-ID>` siehst du die geplanten Prüfungen und die geschätzten Kosten. Mit `--run` prüfst du Streaming, Werkzeugaufrufe und strukturierte Antworten mit strengem JSON-Schema. Meldet das Modell Embedding-Unterstützung, prüft die Engine auch diese. Jede Prüfung sendet eine kurze Anfrage. Mit `--max-usd <Betrag>` gibst du einen bekannten Schätzbetrag frei, mit `--allow-unknown-cost` einen Test bei unbekanntem Preis. Das Ausgabenlimit des Arbeitsbereichs gilt weiterhin. Die Verbindung speichert das letzte Ergebnis und die daraus abgeleiteten Rollenvorschläge. Bei einem Wechsel von Zieladresse oder Schlüssel ist ein neuer Test nötig. Zeitüberschreitungen und Anmeldefehler erscheinen als ungeprüft.

Besteht das Modell den Streaming-Test, schlägt SubKit Chat und Zusammenfassungen vor. Ein Modell ohne bestätigte Werkzeugaufrufe antwortet im Chat mit Text. Für Workflow-Entwürfe muss es zusätzlich die Prüfungen für Werkzeugaufrufe und strukturierte Antworten bestehen.

Bei Ollama zeigt die Modellliste das vom Modell unterstützte Maximum. Der Fähigkeitstest liest nach den Prüfungen das Kontextfenster des geladenen Modells vom Server. Meldet der Server diesen Wert nicht, erscheint die Kontextgröße im Testergebnis als unbekannt.

`subkit ai connections remove <id>` entfernt die Verbindung und widerruft einen eigens dafür gespeicherten Schlüssel. Listen und Antworten enthalten nur die Verbindungsdaten und die Information, ob ein Schlüssel hinterlegt ist.

Mit `subkit ai roles list --json` siehst du die gespeicherten Modellzuordnungen in ihrer Reihenfolge. Mit `subkit ai roles set chat <verbindungs-id>/<modell> <ersatz-id>/<modell>` legst du sie fest. Du kannst bis zu drei Ziele angeben, auch wenn mehrere Server dasselbe Modell anbieten. Chat, Workflow-Entwurf, Bewertung und Zusammenfassung verwenden ihre eigene Rolle. Die gespeicherte Zuordnung hat Vorrang vor den bisherigen Einstellungen. Mit `subkit ai roles set chat --clear` gelten für diese Rolle wieder die bisherigen Einstellungen. Entferne eine Verbindung aus allen Rollen, bevor du sie löschst.

Im Chat und über MCP zeigt dir `ai_connection_status` das Standardmodell für den Chat, das Ersatzmodell und die letzten Fähigkeitstests je Verbindung. Dafür brauchst du `settings:read`. Mit `get_llm_usage` siehst du, welches Modell einen früheren Aufruf beantwortet hat. Bei benannten Verbindungen enthält der Eintrag auch die Verbindungs-ID. So lassen sich zwei Server mit demselben Modell unterscheiden.

Der Nutzungsbericht und das Monatsbudget verwenden bei benannten Verbindungen die für den jeweiligen Aufruf ermittelten Kosten. Ein lokal installiertes Ollama-Modell hat keine Modellgebühr. Meldet ein Gateway einen Tarif, zählen seine Tokenpreise und seine Gebühr pro Anfrage. Bei unbekanntem Preis weist der Bericht die Aufrufe gesondert aus. Eine spätere Änderung der Verbindung behält die Beträge früherer Aufrufe bei.

## Freigaben im Arbeitsbereich

Zwei Einstellungen des Arbeitsbereichs legen fest, wann eine Person eine Aktion freigibt. Beide stehen unter **Einstellungen → Team & Kosten → Regeln**, nur Administratoren ändern sie, und keine gehört zur Engine-Konfiguration unten:

| Einstellung | Gilt für | Standard |
| --- | --- | --- |
| **Deine Regeln** | Anfragen an externe Systeme und Desktop-Aktionen. | Fragt vor schreibenden Aktionen. |
| **Änderungen an SubKit über KI-Clients ohne Rückfrage erlauben** | Umkehrbare Anlage- und Änderungs-Tools, die ein KI-Client direkt über MCP aufruft. Löschen, Widerrufen, das Übernehmen von Vorschlägen, Zugangsdaten und „Vor dem Schreiben fragen“ fragen weiter. | Aus. |

„Wann SubKit fragt“ beschreibt beide Einstellungen und ordnet jedes Tool einer Klasse zu.

Die Referenz unten wird aus der Konfiguration erzeugt und ist deshalb auf Englisch.
