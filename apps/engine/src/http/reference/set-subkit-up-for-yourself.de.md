---
slug: set-subkit-up-for-yourself
title: SubKit auf dich einstellen
summary: Wähle deine erste Aufgabe und passe deine persönlichen Einstellungen an.
section: work
order: 13
audience: public
---
## SubKit auf dich einstellen

Beim ersten Einstieg wählst du die Aufgabe, die SubKit dir abnehmen soll. Dafür brauchst du Ausführungsrechte für Workflows oder Schreibrechte für Einstellungen.

1. Wähle eine Aufgabe aus den Vorschlägen oder beschreibe sie in eigenen Worten.
2. Prüfe die Auswahl und wähle **So übernehmen**. Für eine vorgeschlagene Aufgabe merkt sich SubKit den ersten passenden Dienst, wenn du bisher keinen ausgewählt hast. Hast du Leserechte für Verbindungen, kannst du einen vorhandenen Zugang in der Testumgebung öffnen. Mit Schreibrechten kannst du bei Bedarf die passende Dienstvorlage direkt hier einrichten.

Für eine der sechs vorgeschlagenen Aufgaben kannst du **Erst mit Beispieldaten ausprobieren** wählen. SubKit zeigt das Ergebnis mit mitgelieferten Daten direkt in der Aufgabenwahl. Über **Entwurf im Chat öffnen** kannst du an diesem Entwurf weiterarbeiten. Wie bei jedem neuen Workflow probiert der Chat ihn aus und endet in einer Karte: **Speichern und jetzt ausführen** speichert ihn, schaltet ihn ein und startet den ersten Run. [Dein erster Workflow](setup.md#dein-erster-workflow) führt dich hindurch.

Darfst du Workflows anlegen und freigeben, speichert **Geprüften Entwurf speichern** das Beispiel in einem leeren Arbeitsbereich direkt hier. Bestätige die angezeigte Version für Test und wähle dann **Freigegebenes Beispiel im Test starten**. Nach dem Start öffnet sich der Chat zu diesem Run. Bei Vier-Augen-Freigabe lässt du den Einstieg geöffnet: Sobald die zweite Person zugestimmt hat, erscheint der Startknopf.

Mit **Jetzt nicht** überspringst du den Schritt. Für offene Fragen zu Umgebung, Freigeber und Benachrichtigungen übernimmt SubKit die empfohlenen Werte. Deine bisherigen Antworten gelten weiter.

Auf der Übersicht zeigt **Erste Schritte** den Fortschritt deines Arbeitsbereichs. Du siehst die Schritte, für die du berechtigt bist: einen Dienst verbinden, den ersten Workflow starten und einen zweiten Kanal verbinden. Der Run gilt als erledigt, sobald ein gespeicherter Workflow läuft oder erfolgreich abgeschlossen wurde. Eine Entwurfsprobe zählt dabei nicht.

Einen Tag, nachdem du Gmail oder Google Calendar verbunden hast, schlägt dir die Übersicht einmal ein **Morgen-Briefing** vor. **Einrichten** öffnet diese Einrichtung mit dem Morgen-Briefing als Auswahl. Dort probierst du es mit Beispieldaten aus, prüfst den Workflow und planst ihn ein. Der Vorschlag verschwindet, sobald der Workflow existiert. Mit **Nicht mehr anzeigen** blendest du ihn für dich dauerhaft aus.

### Deine persönlichen Einstellungen

| Frage | Auswahl | Stellt ein |
| --- | --- | --- |
| „Was soll SubKit dir abnehmen?“ | **Rechnungen ablegen**, **Tageszahlen per Mail**, **Woche zusammenfassen**, **Offene Tickets auflisten**, **Preisseite beobachten**, **Nach Zahlung Zugang freischalten**, **Morgen-Briefing** (Termine aus Google Calendar und ungelesene Mails, werktags am Morgen) oder **Etwas anderes** mit eigenem Text | Den ersten Vorschlag im Chat und den Vorschlag zum ersten Workflow-Run auf der Übersicht. |
| „Welche Dienste nutzt du dafür?“ | Gmail, Google Drive, Google Sheets, Slack, Jira, GitHub, Notion, HubSpot, Stripe oder **Anderer Dienst** | Welche Connectors die „Ersten Schritte“ zuerst anbieten. |
| „Wer gibt frei, was SubKit tun darf?“ | **Ich selbst** (empfohlen), **Jemand anderes im Team** oder **Wir zu zweit: einer baut, einer gibt frei**, jeweils mit E-Mail-Adresse | Wer Freigabe-Hinweise bekommt, ob eine Einladung vorbereitet wird und, bei „Wir zu zweit“, ob jede Workflow-Freigabe zwei Personen braucht. |
| „Wo soll Neues zuerst laufen?“ | **Erst im Test** (empfohlen) oder **Direkt im Echtbetrieb** | Die Standardumgebung für neue Workflows und Aufgaben. |
| „Wann darf SubKit dich benachrichtigen?“ | **Sofort** (empfohlen), **Nur zu meinen Arbeitszeiten** oder **Einmal täglich als Zusammenfassung** | Benachrichtigungen und Ruhezeiten. |
| „Wie viel darf SubKit im Monat für KI ausgeben?“ (nur Administratoren) | **20 $**, **50 $** (empfohlen), **200 $** oder **Ohne Grenze** | Das monatliche KI-Budget des Arbeitsbereichs. |

Das Budget findest du in den Einstellungen des Arbeitsbereichs. Das KI-Budget gilt für den ganzen Arbeitsbereich; was bei 80 % und 100 % passiert, steht in „Nutzung und Kosten im Blick“. Unter **Einstellungen** › **Einrichtung** führt diese Zeile zu **Einstellungen** › **Budget**, der einen Stelle, an der das Budget geändert wird.

Die ersten beiden Antworten ändern nur, was dir das Cockpit zuerst vorschlägt. Sie verbinden keinen Dienst und legen keinen Workflow an. Die anderen drei ändern, wie SubKit arbeitet:

- **Standardumgebung.** Eine neue Aufgabe und die Prüfung eines neuen Workflows starten in dieser Umgebung. Die Umgebung eines einzelnen Workflows oder einer Aufgabe wählst du weiterhin selbst.
- **Freigaben und Benachrichtigungen.** Beides ist in „Benachrichtigungen und Ruhezeiten“ beschrieben.

### Wir zu zweit: einer baut, einer gibt frei

Mit dieser Antwort braucht jede Workflow-Freigabe im Arbeitsbereich zwei verschiedene Personen. Die erste Person gibt frei, die Freigabe wartet, und erst die Freigabe einer zweiten Person, die freigeben darf, lässt den Workflow laufen. Niemand gibt allein frei, auch nicht im Chat oder über eine Aufgabe.

- Einschalten darf das nur eine Administratorin oder ein Administrator. Bist du keine bzw. keiner, liest du, dass jemand mit diesen Rechten es einschalten muss.
- Es braucht mindestens zwei Personen, die freigeben dürfen. Ist die genannte Person noch nicht beigetreten, startet die Freigabe zu zweit von selbst, sobald sie beigetreten ist.
- Eine wartende Freigabe endet nach 72 Stunden. Sie endet auch, wenn sich der Workflow vor der zweiten Freigabe ändert.
- Wählst du später **Ich selbst**, bleibt die Freigabe zu zweit eingeschaltet. Ausschalten kann sie nur eine Administratorin oder ein Administrator, und das Audit-Log hält es fest.

„Referenz: Freigabe zu zweit, Einladungen, Offline-Berichte und Benachrichtigungspause“ listet Routen und Zustände.

### Antworten später ändern

1. Öffne **Einstellungen** und darin **Einrichtung**.
2. Wähle bei der Antwort, die du ändern willst, **Ändern**.
3. Wähle die neue Antwort und dann **Übernehmen**. Du liest „Einstellung übernommen“.

Jede Änderung wirkt sofort auf die genannte Einstellung.

Wann SubKit vor einem Schritt fragt, ist keine Antwort der Einrichtung. Das entscheiden dein Auftrag und deine Regeln; wie, steht in „Wann SubKit fragt“, auch die Regel **Vor dem Schreiben fragen**.

Die Übersicht der **Einstellungen** zeigt deine Wahl in einer Zeile, zum Beispiel „Erst im Test · Sofort“.

### Gut zu wissen

- Die Antworten gehören dir, nicht dem Arbeitsbereich. Jede Person stellt SubKit für sich ein.
- Der Audit-Trail hält jede Änderung als „Einrichtung geändert“ fest.
- Die empfohlenen Werte sind: **Erst im Test**, **Ich selbst** und **Sofort**, für Administratoren außerdem **50 $** als monatliches KI-Budget.
- Nennst du als Administrator eine Adresse, die noch nicht im Arbeitsbereich ist, bereitet SubKit eine Einladung vor und verschickt keine E-Mail. Die eingeladene Person kommt als Mitglied in den Arbeitsbereich; neben dem Feld steht deshalb „Rolle: Mitglied“. Diese Rolle darf freigeben.
- Nennst du eine Person, deren Rolle nicht freigeben darf, speichert SubKit die Wahl und warnt unter **Einstellungen** › **Einrichtung**: „… darf mit der aktuellen Rolle nichts freigeben. Freigabe-Mitteilungen bleiben bei dir, bis ein Administrator die Rolle ändert.“
- Nennst du ohne Administrator-Rolle eine unbekannte Adresse, wird sie gespeichert, aber niemand eingeladen. Sobald ein Administrator die Adresse einlädt oder anlegt, verknüpft SubKit deine Wahl von selbst; die Hinweise gehen an die Person, sobald sie beigetreten ist.
- Wählst du **Nur zu meinen Arbeitszeiten**, gibst du neben **Von** und **Bis** deine **Arbeitstage** an. Vorbelegt sind Montag bis Freitag.

### Deine persönlichen Notizen

Wenn du SubKit in einem Chat sagst, wie du etwas haben möchtest, legt es eine kurze Notiz an – mit deinen eigenen Worten als Quelle. Nur du kannst diese Notizen lesen, kein Teammitglied und kein Admin. Notizen, die zu deiner Frage passen, nutzt SubKit in seinen Antworten an dich.

1. Öffne im Cockpit **Notizen**.
2. Wähle unter **Welche Notizen** zwischen **In Verwendung** und **Archiviert**.
3. Klicke auf eine Notiz. **Woher weißt du das?** zeigt die Nachricht, in der du es geschrieben hast. **Nachricht öffnen** führt zur Unterhaltung.

Jede Notiz gehört zu einem Bereich: **Über dich**, **So magst du es**, **Personen**, **Routinen** oder **Erkenntnisse**. Der Status zeigt, wie sicher SubKit ist:

| Status | Bedeutung |
| --- | --- |
| **Von dir bestätigt** | Das hast du bestätigt oder selbst geschrieben. |
| **Gelernt** | Das hast du in mehreren Unterhaltungen gesagt. |
| **Einmal erwähnt** | Das hast du einmal gesagt. Bestätige, was stimmt. |

### SubKit etwas merken lassen

Schreib im Chat zum Beispiel: „Merk dir, dass ich vom 10. bis 14. Dezember im Urlaub bin.“ SubKit liest deine Nachricht sofort und zeigt das Ergebnis als Karte:

- **Gemerkt** zeigt, was es behalten hat. **Notiz öffnen** führt zur Notiz.
- **Nichts gemerkt** nennt den Grund: Der Text stand nicht in deinen eigenen Worten (eingefügter oder zitierter Text zählt nicht), er sah aus wie ein Passwort oder Schlüssel, deine Notizen sind voll, es ist schon notiert, oder das Enddatum war unklar.

Ein Plan oder Termin mit Datum behält dieses Datum als Ende. Die Notiz zeigt **Gilt bis** mit dem Tag. Danach nutzt SubKit sie im Chat nicht mehr und archiviert sie beim nächsten Aufräumen.

### Was SubKit selbst aufräumt

SubKit archiviert eine Notiz in drei Fällen von selbst. Gelöscht wird nie.

| Angezeigter Grund | Wann |
| --- | --- |
| **Das Enddatum ist vorbei** | Der Tag unter **Gilt bis** ist vorüber. |
| **Nur einmal gefolgert, nie bestätigt** | SubKit hat es aus einer Nachricht gefolgert, du hast es nie bestätigt, und es hat sich 60 Tage nicht geändert. |
| **In einer anderen Notiz mit gleichem Text behalten** | Zwei Notizen in einem Bereich sagten dasselbe. Die stärkere bleibt. |

Du findest diese Notizen unter **Archiviert** und kannst sie wiederherstellen. Eine wiederhergestellte Notiz, deren Enddatum vorbei ist, hat danach kein Enddatum mehr.

### Deine Notizen aktuell halten

Öffne eine Notiz, um sie zu ändern.

| Aktion | Was sie bewirkt |
| --- | --- |
| **Bestätigen** | Markiert die Notiz als richtig. Danach gilt sie als **Von dir bestätigt**. |
| **Bearbeiten** | Dein neuer Text ersetzt die Notiz. Der alte Text bleibt unter **Frühere Versionen**. |
| **Archivieren** | SubKit verwendet die Notiz nicht mehr. Du findest sie unter **Archiviert**. |
| **Wiederherstellen** | Holt eine archivierte Notiz zurück in die Verwendung. |
| **Vergessen** | Löscht die Notiz, ihre früheren Versionen und die gespeicherten Zitate endgültig. Das lässt sich nicht rückgängig machen. |
| **Mit dem Team teilen** | Schickt den Text und deine Zitate in den **Eingang** des Teams. Dort kann ein Teammitglied sie in Wissen übernehmen. Deine Notiz selbst bleibt privat. |
| **Exportieren** | Lädt deine Notizen in Verwendung als Markdown-Datei herunter. |

Zum Teilen brauchst du `intake:write`.

### Neue Notizen abschalten

1. Öffne **Einstellungen** › **Allgemein**.
2. Schalte **Neue Notizen speichern** aus.

Danach legt SubKit keine neuen Notizen mehr an. Vorhandene Notizen bleiben, bis du sie vergisst. Ab Werk ist der Schalter eingeschaltet.

Gut zu wissen:

- Notizen gehören einer Person. API-Schlüssel und Systemkonten haben keine Notizen.
- Ändern kannst nur du deine Notizen, angemeldet im Cockpit.
- Notizen speichern nie Passwörter, Schlüssel oder Tokens. Einen Text, der danach aussieht, lehnt SubKit ab.
- In Verwendung sind höchstens 300 Notizen mit je bis zu 600 Zeichen.
- Ein Enddatum liegt höchstens zwei Jahre in der Zukunft.
- Das Audit-Log hält fest, dass eine Notiz vergessen oder exportiert wurde, nie ihren Text.
- Wird der ganze Arbeitsbereich gelöscht, sind auch alle Notizen darin gelöscht.

### Wenn etwas nicht klappt

| Was du siehst | Was du tust |
| --- | --- |
| „Die empfohlenen Einstellungen wurden nicht gespeichert“ | Geändert wurde nichts. Mit **Ohne Speichern weiter** arbeitest du mit den empfohlenen Einstellungen weiter. Dieser Browser merkt sich deine Wahl; in einem anderen Browser erscheint der Schritt noch einmal. |
| „Die Einstellung wurde nicht übernommen“ | Deine bisherige Wahl gilt weiter. Versuch es erneut. |
| „Deine Einrichtung konnte nicht geladen werden“ | Wähle **Erneut versuchen**. |
| „Gib eine gültige E-Mail-Adresse ein, zum Beispiel anna@example.com.“ | Prüfe die Adresse der Person, die freigeben soll. |
| „Wähl mindestens einen Dienst.“ | Wähle einen Dienst oder **Anderer Dienst**. |
| Der Schritt erscheint nicht | Du hast ihn schon beantwortet oder mit **Jetzt nicht** übersprungen, oder dir fehlen sowohl `workflow:run` als auch `settings:write`. Deine Antworten stehen unter **Einstellungen › Einrichtung**. |
| „Du hast die Höchstzahl an Notizen in Verwendung erreicht. Archiviere oder vergiss zuerst eine.“ | Archiviere oder vergiss eine Notiz, die du nicht mehr brauchst. |
| „Der Text sieht aus, als enthielte er ein Passwort, einen Schlüssel oder ein Token. So etwas steht nie in Notizen.“ | Entferne das Passwort, den Schlüssel oder das Token aus dem Text. |
| „Zu diesem Thema ist eine neuere Notiz in Verwendung. Archiviere oder vergiss zuerst diese.“ | Archiviere oder vergiss die neuere Notiz und versuch es dann erneut. |
| „Deine Rolle darf nichts in den Eingang des Teams legen. Frag einen Admin.“ | Bitte eine Administratorin oder einen Administrator um `intake:write`. |

### Das Gleiche über die HTTP-API

`GET /v1/identity/me/setup` liest deine Antworten. Das Feld `unset` nennt, was du noch nicht gewählt hast, und `recommended` die empfohlenen Werte.
`PUT /v1/identity/me/setup` speichert Antworten. Felder, die du weglässt, behalten ihren Wert.

```bash
curl -s -X PUT "$SUBKIT_URL/v1/identity/me/setup" \
  -H "Authorization: Bearer $SUBKIT_KEY" \
  -H "Content-Type: application/json" \
  -d '{"ask_before_writing":true,"default_environment":"dev"}'
```

Alle Felder stehen in „Referenz: Desktop-App, Regeln, Zeitpläne und Fehlerberichte“.

Der Schalter **Neue Notizen speichern** ist das Feld `save_new_notes`. Deine Notizen liegen unter `/v1/identity/me/notes`: `GET /v1/identity/me/notes` listet sie, `GET /v1/identity/me/notes/{id}` liest eine mit ihren Quellen und früheren Versionen, und `POST /v1/identity/me/notes/export` exportiert sie als Markdown. Ändern lässt sich eine Notiz nur angemeldet im Cockpit.
