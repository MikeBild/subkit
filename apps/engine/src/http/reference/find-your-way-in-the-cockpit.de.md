---
slug: find-your-way-in-the-cockpit
title: Im Cockpit zurechtfinden
summary: Nutze Leiste, Suche, Chat-Feld, Fehlerhinweise und Umgebungs-Kennzeichen im Cockpit.
section: work
order: 15
audience: public
---
## Im Cockpit zurechtfinden

Dieses Kapitel ist für alle, die täglich im Cockpit arbeiten.
Danach wechselst du die Bereiche mit der Tastatur, fragst von jeder Seite aus, liest einen Fehlerhinweis und erkennst, ob etwas im Test oder im Echtbetrieb läuft.

### Der Aufbau

| Ort | Inhalt | Tastenkürzel |
| --- | --- | --- |
| Leiste, links | Der Wechsler für den Arbeitsbereich, dann **Chat**, **Eingang**, **Workflows** und **Agenten**. Darunter, leiser: **Tresor** und **Audit**. | 1 bis 4, in der installierten App ⌘1 bis ⌘4 |
| Kopfzeile | Links die Seite, in der Mitte **Suchen oder springen …**, rechts **Einstellungen** und dein Konto. | ⌘K, unter Windows und Linux Strg+K |
| Chat-Feld, unten | Eine Nachricht an den Chat mit der Seite als Kontext. | |

1. Drücke 1 bis 4, um einen Bereich der Leiste zu öffnen. Die Tasten wirken, solange kein Textfeld den Fokus hat.
2. Drücke ⌘K, um Seiten, Workflows, Agenten, Unterhaltungen und Einstellungen zu durchsuchen. Ohne Treffer fragt der erste Eintrag im Chat.
3. Schreib ins Chat-Feld unten auf einer Seite. Der Chat weiß, von welcher Seite du kommst; **Kontext entfernen** nimmt sie heraus.

**Konnektoren**, **Quellen**, **Skills**, **Dateien**, **Notizen**, **Nutzung** und **API-Zugang** findest du in den **Einstellungen**.

### Einen Fehlerhinweis lesen

Geht etwas schief, erscheint der Hinweis dort, wo es passiert ist: in der Karte, im Dialog oder über der Liste. Jeder Hinweis hat denselben Aufbau.

| Teil | Was er sagt |
| --- | --- |
| Titel | Was passiert ist. |
| Text | Was das für dich heißt. Steht dort nichts Eigenes, liest du „Es wurde nichts geändert.“ |
| Eine Schaltfläche | Die eine Handlung, die weiterhilft, zum Beispiel **Erneut versuchen**, **Neu anmelden**, **Freigabe prüfen**, **Im Chat beheben** oder **Administrator fragen**. |
| **Details** | Zugeklappt. Darin stehen **Code**, **HTTP-Status**, **Anfrage-ID** und **Zeit**. |

1. Lies Titel und Text.
2. Wähle die angebotene Handlung.
3. Hilft sie nicht, klappe **Details** auf und wähle **Einzelheiten kopieren** oder **Fehler melden**.

Kann eine Liste oder eine Seite nicht geladen werden, bietet sie **Erneut versuchen** an. Wie du einen Fehler meldest, steht in „Einen Fehler melden“.

### Test und Echtbetrieb erkennen

SubKit trennt zwei Umgebungen: **Test** und **Echtbetrieb**. Ein Kennzeichen mit einem dieser beiden Wörter steht überall dort, wo die Umgebung über die Wirkung entscheidet:

- an den Punkten im **Eingang**,
- an den Connectors eines Workflows und im Katalog der Connectors,
- im Freigabe-Dialog und am Hinweis auf eine endende Freigabe,
- unter **Details** einer Aufgabe.

Lies das Kennzeichen, bevor du etwas freigibst oder erneuerst. Eine Freigabe gilt immer nur für die genannte Umgebung.

### Markdown-Dokumente ansehen

Skills, Wissensquellen, Einträge im **Eingang** und Dateien, die Markdown enthalten, öffnen sich in derselben Dokument-Ansicht.

1. Öffne das Dokument.
2. Wähle unter **Ansicht** zwischen **Darstellung** und **Markdown**. **Darstellung** zeigt den formatierten Text, **Markdown** den Quelltext zum Lesen und Kopieren.
3. Bei längeren Dokumenten springst du über **Inhalt** zu einer Überschrift. Das Inhaltsverzeichnis erscheint ab drei Überschriften, wenn die Spalte breit genug ist.

### Einen Eintrag erledigen

Die Zahl neben **Eingang** ist überall gleich: in der Leiste links, im Seitentitel, am App-Symbol und in der Menüleiste der Desktop-App. Sie zählt die Zeilen deines Eingangs.

1. Öffne den **Eingang**.
2. Wähle einen oder mehrere Einträge und dann **Erledigen**.
3. Der Eintrag verschwindet auf allen deinen Geräten und jede Zahl sinkt.

Gut zu wissen:

- **Erledigen** behebt die Ursache nicht. Ein Fehler oder eine Freigabe kommt zurück, sobald sich etwas ändert, zum Beispiel bei einem neuen Fehlschlag. Ein Eintrag ohne Zeitangabe kommt nach 7 Tagen zurück.
- Behebst du die Ursache, verschwindet der Eintrag von selbst, zum Beispiel nach einer Freigabe oder wenn **Verbindung testen** wieder gelingt.
- Andere Personen sehen den Eintrag weiter.
- Unter **Archiv** holst du ihn mit **Wieder anzeigen** zurück.
- Über die HTTP-API erledigt `POST /v1/attention/dismiss` mit `attention_key` einen Eintrag. `POST /v1/attention/unsnooze` zeigt ihn wieder.
- Das Audit-Log hält fest, wer einen Eintrag erledigt hat.

### Einen Eintrag morgen wieder zeigen

Nicht jeder Eintrag im **Eingang** muss sofort erledigt werden. Du kannst einen bis morgen früh ausblenden. Das ändert nur deine eigene Liste.

1. Öffne den **Eingang**.
2. Wähle einen oder mehrere Einträge und dann **Morgen wieder zeigen**.
3. Du liest zum Beispiel „1 auf morgen verschoben“. Der Eintrag kommt morgen um 8 Uhr zurück, in der Zeit deines Geräts.

Gut zu wissen:

- Gesammelte Clips lassen sich nicht auf morgen verschieben. Bei ihnen fehlt die Aktion.
- Ein ausgeblendeter Eintrag schickt dir keine Push-Benachrichtigung.
- Er kommt früher zurück, wenn er dich aus einem anderen Grund braucht.
- Über die HTTP-API blendet `POST /v1/attention/snooze` mit `attention_key` und `until` einen Eintrag für höchstens 30 Tage aus. `POST /v1/attention/unsnooze` zeigt ihn wieder. `GET /v1/attention` listet ausgeblendete Einträge unter `snoozed`.
- Das Audit-Log hält „Eintrag zurückgestellt“ und „Zurückstellung beendet“ fest.

### Wenn etwas nicht klappt

| Was du siehst | Was du tust |
| --- | --- |
| 1 bis 4 tun nichts | Ein Textfeld hat den Fokus. Klick daneben oder nutze ⌘K. |
| Der Hinweis nennt nur ⌘K | Der Hinweis zeigt immer das Mac-Kürzel. Unter Windows und Linux funktioniert Strg+K. |
| „Das konnte nicht geladen werden“ | Wähle **Erneut versuchen**. |
