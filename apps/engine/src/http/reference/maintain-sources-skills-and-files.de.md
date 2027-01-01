---
slug: maintain-sources-skills-and-files
title: Quellen, Skills und Dateien pflegen
summary: Halte das Wissen deines Teams aktuell und hol frühere Stände zurück.
section: work
order: 10
audience: public
---
## Quellen, Skills und Dateien pflegen

Dieses Kapitel ist für alle, die im Cockpit das Wissen ihres Teams pflegen. Du findest Quellen, Skills und Dateien in der Gruppe **Wissen**. Danach weißt du, wer was geändert hat, und holst einen früheren Stand zurück, ohne den jetzigen zu verlieren.

Die drei Begriffe im Alltag:

- **Quelle**: ein Dokument, in dem der Assistent nachschlägt, etwa eine Preisliste oder ein Handbuch.
- **Skill**: eine Regel, an die sich der Assistent hält, etwa eure Vorgaben für Rechnungstexte.
- **Datei**: eine Datei, die ein Workflow liest oder erzeugt, etwa eine Vorlage oder ein Bericht.

### Was du brauchst

- Zum Ansehen: `knowledge:read` für Quellen, `skill:read` für Skills, `file:read` für Dateien.
- Zum Wiederherstellen und Ersetzen: `knowledge:write`, `skill:write` oder `file:write`.

### Eine Arbeitsweise als Skill speichern

Öffne **Skills** und wähle **Skill anlegen**. Eine Vorlage öffnet denselben Editor. Beschreibe eine Entscheidung, die bei der nächsten Aufgabe wieder gelten soll, zum Beispiel „Fehlt im Wochenbericht die Ursache einer Abweichung, kennzeichne sie als offen.“ Speichere den Entwurf. In SubKit Desktop erreichst du den Editor auch über **Darstellung → Anleitung erstellen**.

Im Chat kannst du „Aus diesem Beispiel eine Anleitung erstellen“ schreiben. Nenne den Anlass und das gewünschte Ergebnis. Öffne bei einer vorhandenen Anleitung im Detailmenü **Beispiel prüfen**. Bei einem Entwurf zeigt dir **Einschalten** zunächst den Vergleich mit dem Original. Du kannst einen Probe-Run starten und die geprüfte Fassung anschließend aktivieren. Gib dazu erfundene Daten ein. Bitte bei Bedarf um einen Vergleich ohne Anleitung. Entscheide anschließend, ob du den Entwurf aktivieren möchtest. Dafür brauchst du `skill:activate`.

Im Terminal führt `subkit skills author` durch Titel, Einsatzzweck und Regel. Mit `subkit skills preview <id> --example beispiel.txt --compare` erhältst du beide Beispielergebnisse. `subkit skills get <id> --review` zeigt Entwurf und Original. Mit `subkit skills publish <id> --version <version>` veröffentlichst du die geprüfte Fassung. Hat jemand das Original inzwischen geändert, prüfe die Änderungen erneut.

### Versionen einer Quelle oder eines Skills vergleichen

Jede Änderung an einer Quelle oder einem Skill wird eine neue Version. Zu jeder Version siehst du, wer sie gespeichert hat und wann. Bei Quellen steht oft auch dabei, warum. Bei Quellen bewahrt SubKit bis zu 50 Versionen auf.

1. Öffne **Quellen** oder **Skills** und klicke auf eine Quelle oder einen Skill.
2. Öffne den Tab **Versionen**. Die neueste Version steht oben und ist mit **Aktuell** markiert.
3. Klicke auf eine Version. Unter **Änderung gegenüber v…** siehst du **Vorher** und **Nachher** nebeneinander.

### Eine frühere Version wiederherstellen

1. Öffne die Version wie oben.
2. Wähle **Diese Version wiederherstellen**. Die aktuelle Version lässt sich nicht wiederherstellen.
3. Die Frage **Diese Version wiederherstellen?** erscheint. Bestätige mit **Wiederherstellen**.

SubKit speichert den wiederhergestellten Inhalt als neue Version. Die bisherige Version bleibt unter **Versionen** erhalten, du kannst also jederzeit zurück.

### Unterhaltungen zu einer Quelle oder einem Skill finden

1. Öffne die Quelle oder den Skill.
2. Öffne den Tab **Verwendung**. Jede Unterhaltung erscheint dort als Zeile **Chat**, neben Workflows, Konnektoren und anderen Verwendungen.

Der Tab listet Unterhaltungen, die die Quelle oder den Skill mit einem `@`-Verweis nennen. Bei einer Quelle zählen auch Unterhaltungen, in denen der Assistent die Quelle gelesen oder gefunden hat. Bei einem Skill zählen auch Unterhaltungen, die den Skill geladen haben. Klicke auf eine Zeile **Chat**, um die Unterhaltung zu öffnen.

### Sehen, welche Quellen eine Antwort genutzt hat

Unter einer Antwort im Chat nennt die Zeile **Quellen:** die Wissensquellen und Skills, die SubKit dafür genutzt hat. Klicke auf einen Namen, um die Quelle oder den Skill zu öffnen.

- Die Zeile zeigt bis zu fünf Namen, danach „und … weitere“.
- Dokumentation, die SubKit gelesen hat, etwa zu einem Connector, steht ohne Link da.
- Eine Quelle ohne Namen heißt „Quelle ohne Namen“.
- Hat SubKit für eine Antwort keine Quelle genutzt, fehlt die Zeile.

### Eine Prüfung einer Quelle planen

Wissen veraltet. Ein Prüfdatum erinnert dein Team daran, zu prüfen, ob eine Quelle noch stimmt.

1. Öffne **Quellen** und klicke auf die Quelle.
2. Öffne **Weitere Aktionen** und wähle **Prüfung planen**.
3. Wähle unter **Prüfdatum** den Tag und speichere. Du liest „Prüfdatum für … gespeichert.“

Ab diesem Tag steht die Quelle im **Eingang** mit dem Kennzeichen **Prüfung fällig**. Sind mehrere Quellen fällig, nennt ein Eintrag ihre Zahl, zum Beispiel „3 Wissensquellen sind zur Prüfung fällig“. Wähle den Eintrag, um die Quelle oder die Liste zu öffnen. An der Quelle zeigt **Nächste Prüfung** das Datum, nach Ablauf mit „jetzt fällig“.

Um die Erinnerung zu entfernen, öffne den Dialog erneut und lass das Feld leer. Zum Setzen des Datums brauchst du `knowledge:write`. Den Eintrag im **Eingang** sieht jede Person mit `knowledge:read`.

### Skill-Vorschläge entscheiden

SubKit schlägt Skills vor, wenn sich ein Muster wiederholt. Du entscheidest sie auf der Seite **Skill-Kandidaten**, nicht in der Skill-Tabelle.

1. Öffne **Skills** und klicke im Kopf auf **… Vorschläge offen**.
2. Klicke auf einen Kandidaten und prüfe Inhalt und Geltungsbereich.
3. Wähle **Übernehmen** oder **Verwerfen**. Mehrere Kandidaten wählst du in der Liste aus und entscheidest sie gemeinsam.

Zum Verwerfen brauchst du `skill:write`, zum Übernehmen zusätzlich `skill:activate`. Einen verworfenen Kandidaten schlägt SubKit nicht noch einmal vor.

### Festlegen, für wen ein Skill gedacht ist

Wenn der Assistent einen Workflow entwirft, bekommt er eine Liste aller Skills und den vollständigen Text der Skills, die am besten zur Anfrage passen. Jeden weiteren Skill aus der Liste lädt er nach, wenn er ihn braucht. Ein Skill kommt immer ganz an, nie gekürzt. Das Skill-Feld `audience` hilft bei der Auswahl:

| Wert | Wann der volle Text mitkommt |
|---|---|
| `authoring` | Regeln zum Entwerfen von Workflows. Kommt bei jedem Entwurf mit, für den Platz ist. |
| `connector:<slug>` | Nur wenn der Entwurf einen Connector mit diesem Slug oder aus dieser Vorlage nutzt, zum Beispiel `connector:google-gmail`. Kommt dann zuerst. |
| `driver:<driver>` | Nur wenn der Entwurf einen Connector dieser Art nutzt, zum Beispiel `driver:http`. |
| `runtime` | Nie vorab. Hilfe für den Chat und für laufende Workflows. Wird nur auf Anfrage geladen. |

Ein Skill ohne `audience` behält sein bisheriges Verhalten: Er zählt wie `authoring`. Du setzt das Feld mit `PATCH /v1/skills/{id}`, zum Beispiel `{"audience": ["connector:google-gmail"]}`.

### Einen Skill für MCP-Clients veröffentlichen

Ein aktiver Skill bleibt in SubKit, bis du ihn für MCP veröffentlichst. Setze `mcp_published` mit `PATCH /v1/skills/{id}`, zum Beispiel `{"mcp_published": true}`. Ein MCP-Client sieht den Skill dann nur, wenn sein Zugang `skill:read` hat. Er erhält die aktuelle Version und ihre unterstützenden Dateien über Skills over MCP. Setze das Feld auf `false`, um ihn aus neuen MCP-Lesevorgängen zurückzunehmen.

### Eine Datei ersetzen

1. Öffne **Dateien** und klicke auf die Datei.
2. Öffne **Weitere Aktionen** und wähle **Ersetzen**.
3. Wähle die neue Datei und bestätige mit **Ersetzen**.

Der Verweis auf die Datei bleibt gleich. Workflows und Chat nutzen deshalb sofort den neuen Inhalt, ohne dass du sie anpasst. Der neue Dateiname wird übernommen, der bisherige Inhalt bleibt als frühere Version erhalten.

### Einen früheren Stand einer Datei wiederherstellen

1. Öffne **Dateien** und klicke auf die Datei.
2. Öffne den Tab **Versionen**. Der Tab erscheint, sobald die Datei ersetzt wurde.
3. Klicke auf eine Version. Du siehst ihre Vorschau.
4. Wähle bei einer früheren Version **Diese Version wiederherstellen**.
5. Bestätige im Dialog mit **Diese Version wiederherstellen**.

Der frühere Stand wird als neue Version aktuell. Der jetzige Inhalt bleibt als frühere Version erhalten.

Gut zu wissen:

- SubKit behält die letzten 20 früheren Versionen einer Datei.
- Löschst du eine Datei, entfernt das auch alle ihre früheren Versionen.
- Hat eine andere Datei genau denselben Inhalt, lehnt SubKit das Wiederherstellen ab. Sobald du diese Datei löschst, klappt es.

### Wenn etwas nicht klappt

| Was du siehst | Was du tust |
| --- | --- |
| **Diese Version wiederherstellen** fehlt | Du hast die aktuelle Version geöffnet. Öffne eine frühere. Fehlt der Button weiter, bitte eine Administratorin oder einen Administrator um das Schreibrecht für Quellen oder Skills. |
| „Für diese Version ist kein Stand gespeichert; sie lässt sich nicht wiederherstellen.“ | Wähle eine andere Version oder ändere den Skill direkt. |
| Der Tab **Versionen** fehlt | Die Datei wurde noch nie ersetzt. Es gibt noch keine früheren Versionen. |
| **Ersetzen** fehlt im Menü | Bitte eine Administratorin oder einen Administrator um `file:write`. |
| **Prüfung planen** fehlt unter **Weitere Aktionen** | Bitte eine Administratorin oder einen Administrator um `knowledge:write`. |

### Dasselbe im Terminal

Dateien ersetzt du auch mit der Kommandozeile `subkit`. Wie du sie einrichtest, steht im Kapitel „Die subkit-CLI auf deinem Rechner verwenden“.

```bash
subkit files replace <file-id> <path>
subkit files versions <file-id>
subkit files restore <file-id> <version>
```

Das Prüfdatum einer Quelle setzt oder entfernst du so:

```bash
subkit knowledge-sources patch <source-id> --review-due 2026-12-31
subkit knowledge-sources patch <source-id> --review-due none
```

Eine Quelle aus einer Webadresse legst du so an. Mit `refresh` liest SubKit die Adresse später erneut, zum Beispiel nach einem Release:

```bash
subkit knowledge-sources create --url https://docs.example.com/handbook
subkit knowledge-sources refresh <source-id>
```
