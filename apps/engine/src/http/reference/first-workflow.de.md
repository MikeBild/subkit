---
slug: first-workflow
summary: Bring deinen ersten Workflow vom Satz im Chat bis zum geprüften Run.
order: 5
section: start
audience: public
---
## Dein erster Workflow

Am Ende dieses Kapitels hast du einen bestätigten Workflow und einen ersten Run, dessen Schritte du nachlesen kannst.
Du beschreibst eine Aufgabe im Chat, lässt SubKit sie ausprobieren, bestätigst sie einmal und liest das Ergebnis.
Das funktioniert in SubKit Cloud und auf einer selbst betriebenen Engine gleich.

Willst du zuerst mit Beispieldaten arbeiten, führt dich der persönliche Einstieg bis zum ersten Probe-Run. [SubKit auf dich einstellen](setup.md#subkit-auf-dich-einstellen)

### Was du brauchst

- Ein SubKit-Konto in einem Arbeitsbereich.
  - Cloud: `https://subkit-cloud.mikebild.dev`
  - Selbst betrieben: `https://<deine-engine>`. Die Adresse öffnet im Browser das Cockpit.
- Das Recht, Workflows anzulegen und zu starten. Fehlt ein Button, bitte eine Administratorin oder einen Administrator darum.
- Einen KI-Anbieter für längerfristige Arbeit. Ein neuer Cloud-Arbeitsbereich kann zuerst drei beantwortete Nachrichten innerhalb von sieben Tagen ausprobieren. Eine selbst betriebene Engine nutzt einen bereits eingerichteten Anbieter oder zeigt das Beispiel mit fiktiven Daten.

### Anmelden

1. Öffne das Cockpit.
2. Wähle **Mit Konto anmelden**.

Nach einer neuen Cloud-Registrierung landest du direkt im Chat. Sonst öffnet sich dein zuletzt gewählter Einstieg im Arbeitsbereich.
Selbst betrieben ohne Anmeldeanbieter? Wähle stattdessen **Mit API-Schlüssel anmelden** und gib deinen Schlüssel ein.

### Die Aufgabe beschreiben

1. Öffne in der Navigation **Chat**.
2. Wähle **Neue Unterhaltung**.
3. Beschreibe die Aufgabe in eigenen Worten: was hineingeht, was passieren soll, was herauskommt.
   Beispiel: „Hol die offenen Issues meines GitHub-Repositorys und gib mir eine kurze Liste mit Titel und Link.“
4. Beantworte die Rückfragen von SubKit. Braucht die Aufgabe einen Dienst, bittet dich SubKit,
   ihn zu verbinden oder dich dort anzumelden.

Gut zu wissen: Eine kleine Aufgabe lässt sich leichter prüfen. Erweitern kannst du den Workflow später im selben Chat.

### Ausprobieren lassen

Ist der Workflow fertig, probiert SubKit ihn in einem Probe-Run aus. Ein Probe-Run liest wirklich aus deinen Systemen und hält jede Anfrage zurück, die etwas ändern würde. So wird nichts geschrieben. Bis hierhin fragt SubKit nichts, und außerhalb von SubKit hat sich nichts geändert.

Ohne Chat legst du einen Workflow unter **Workflows** mit **Workflow erstellen** an. Der Assistent führt dich durch **Wie**, **Was**, **Wann** und **Prüfen**.

### Einmal bestätigen

Ein neuer Workflow berührt nichts außerhalb von SubKit, bis ein Mensch ihn bestätigt. Nach einem bestandenen Probe-Run zeigt der Chat dafür eine Karte:

| Zeile | Was sie sagt |
| --- | --- |
| **Läuft in** | Wo der Workflow läuft: **Echtbetrieb** oder **Test**. |
| **Was er tut** | Jeder Connector mit dem, was der Workflow dort liest oder schreibt. |
| **Danach automatisch** | Der Zeitplan, wenn der Workflow einen hat. |
| „Der erste Run nutzt die Eingaben aus dem Probe-Run.“ | Der erste echte Run wiederholt den Probe-Run, diesmal mit seinen Schreibzugriffen. |

Die Karte erscheint nur, wenn ein Klick auch tun kann, was sie verspricht. Braucht ein Schritt noch eine Grenze, nennt der Chat stattdessen, was zu reparieren ist, und repariert es zuerst. Hast du nur einen Entwurf verlangt, etwa „speichere ihn als Entwurf“, speichert SubKit ihn und fragt nichts; bitte darum, ihn auszuführen oder einzuschalten, wenn du die Karte willst. Eine beantwortete Karte kommt bei einer Rückfrage nicht wieder.

Wähle einen von drei Buttons:

- **Speichern und jetzt ausführen** speichert den Workflow, schaltet ihn ein und startet den ersten Run. Der Chat macht mit dem Ergebnis weiter.
- **Nur speichern** speichert ihn als Entwurf. Noch läuft nichts.
- **Nicht jetzt** schaltet nichts ein. Bitte später im Chat darum, ihn auszuführen, dann öffnet sich die Karte wieder.

Bis du bestätigst, steht auf der Seite eines Workflows mit Zeitplan, dass der Zeitplan nach der ersten Bestätigung startet. Solange die Karte offen ist, führt dich **Bestätigung öffnen** dorthin. Änderst du den Zeitplan eines bestätigten Workflows, läuft der alte weiter, bis die Änderung bestätigt ist. Die Seite zeigt dann beide.

Hat der Probe-Run keine Eingaben hinterlassen, heißt der erste Button **Im Echtbetrieb einschalten** oder **In der Testumgebung einschalten**: Er speichert den Workflow und schaltet ihn ohne Run ein.

In Slack, Google Chat und Telegram öffnest du die Karte über den Button im Cockpit. Melde dich mit dem Konto an, dem die Unterhaltung gehört, und bestätige dort.

Du kannst auch im Cockpit-Chat antworten. Ist das die einzige offene Karte, wirkt „ja“ oder „los“ wie **Speichern und jetzt ausführen** und „nur speichern“ wie **Nur speichern**. Sind mehrere Karten offen, fragt SubKit einmal, welche du meinst. Eine Freigaberegel deines Arbeitsbereichs, die jede Wirkung des Workflows abdeckt, bestätigt ihn für dich. Die Karte zeigt dann „Durch die Regel ‚…‘ bestätigt.“ [Wann SubKit fragt](setup.md#wann-subkit-fragt) erklärt diese Regeln.

Diese eine Bestätigung deckt Speichern, Einschalten, den Zeitplan und den ersten Run ab, auch bei einem Workflow, der nur liest. Eine bestätigte Version läuft ohne Rückfrage weiter, auch nach Zeitplan, bis du sie unter **Übersicht › Freigaben** widerrufst. Eine neue Version braucht keine neue Bestätigung, solange sie nicht mehr Systeme, Adressen oder Schreibrechte anfasst als die bestätigte. Greift sie weiter, fragt SubKit erneut und nennt den Unterschied. Bei Vier-Augen-Freigabe zeigt die Karte „Gespeichert. Eine zweite Person muss noch zustimmen, bevor er läuft.“

**Start aus dem Chat.** Schaltest du **Vor dem Schreiben fragen** ein, kommt nur eine Frage hinzu: SubKit fragt vor einem Schreibzugriff, der noch nicht bestätigt ist. Ein Start aus dem Chat läuft deshalb ohne Rückfrage, wenn die Bestätigung genau diesen Run deckt: dieselbe Version, dieselbe Umgebung und unveränderte Wirkung. Der Audit-Trail nennt die Bestätigung, die den Start gedeckt hat. In zwei Fällen fragt SubKit weiterhin: wenn ein Run Daten aus einem früheren Run weitergibt und wenn du der Unterhaltung gesagt hast, jeden Start zu bestätigen. [Wann SubKit fragt](setup.md#wann-subkit-fragt) erklärt die Einstellung.

**Wenn SubKit ohne neue Version erneut fragt.** Eine Bestätigung gilt für die Connectors, wie sie geprüft wurden. Wird ein Connector neu angemeldet oder ändert sich seine Konfiguration, braucht der Workflow eine neue Bestätigung, auch wenn seine Schritte gleich geblieben sind.

**Ein Connector, den es nur in Test gibt.** Braucht er keine Anmeldung, etwa eine öffentliche Wetter-API, sagt die Karte „Übernimmt 1 öffentlichen Konnektor in den Echtbetrieb: …“, und deine Bestätigung zieht ihn zusammen mit dem Workflow dorthin um. Der Workflow behält seine Version, nichts muss doppelt angelegt werden, und der Audit-Trail hält den Umzug fest. Danach gibt es den Connector nicht mehr in Test, auch nicht für andere Workflows, die ihn nutzen. Ein neuer Workflow damit bekommt trotzdem seinen Probe-Run: Der Probe-Run liest über den umgezogenen Connector und hält jede Anfrage zurück, die etwas ändern würde. Ein Run in Test, der etwas schreiben würde, wird abgelehnt. Ein Connector mit Anmeldung oder Schlüssel bleibt in Test. Die Karte sagt dann, dass es ihn nur in der Testumgebung gibt, und du bittest SubKit im Chat, ihn in den Echtbetrieb zu übernehmen. Dafür braucht es das Recht `connector:promote`.

**Wenn ein Schritt eine Grenze braucht.** Ein Schritt braucht eine Grenze, bevor eine Bestätigung ihn abdecken kann. Eine Grenze legt fest, wohin der Schritt senden oder speichern darf, welche Werte sich ändern dürfen und wie viel er senden darf. Fehlt eine Grenze, lautet der Status **Umbau nötig vor der Freigabe** und bietet **Grenzen festlegen** an.

1. Wähle **Grenzen festlegen**. SubKit liest, was der Schritt in früheren Runs getan hat, und listet die vorgeschlagenen Grenzen auf.
2. Prüfe die Liste und wähle **Grenzen übernehmen**. SubKit speichert eine neue Version und zeigt sie dir zur Bestätigung. Werte, die eine Grenze auflistet, werden im Workflow gespeichert, prüfe sie deshalb vor der Bestätigung.
3. Ist der Schritt noch nie gelaufen, wähle **Probe-Run starten**. Ein Probe-Run liest wirklich aus deinen Systemen und hält jede Anfrage zurück, die etwas ändern würde. So wird nichts geschrieben.

Vier Arten von Schritten können eine Grenze bekommen, die sie bisher nicht bekommen konnten:

- **Ein Connector, der eigene Query-Parameter anhängt.** Die festen Parameter des Connectors zählen zur Adresse. Der Dialog nennt sie, aber nicht ihre Werte.
- **Blättern im Inhalt, den ein Schritt sendet.** Die Grenze enthält die höchste Zahl von Seiten. Von Seite zu Seite ändern sich nur die Felder zum Blättern.
- **Ein Kopffeld, dessen Wert sich je Run ändert, etwa `Idempotency-Key`.** Die Grenze nennt das Kopffeld und die Regel, die sein Wert erfüllen muss. Der Name des Kopffelds bleibt fest. Ändern sich Name oder Regel, prüfst du den Schritt erneut.
- **Ein Tool-Aufruf an einem MCP-Server.** Die Grenze nennt das eine Tool, welche Argumentwerte sich ändern dürfen und ob der Aufruf liest oder Daten ändert. Ein Aufruf, der Daten ändern kann, wird nie automatisch wiederholt. Sein Schritt trägt `max_retries: 0`. SubKit prüft die Beschreibung des Tools vor jedem Aufruf. Beschreibt der Server das Tool später anders, hält der nächste Run an, und du prüfst erneut.

Manches bleibt außerhalb jeder Grenze, weil die Grenze sonst nichts mehr aussagen würde:

- Blättern ohne höchste Zahl von Seiten,
- eine Anfrage, deren Adresse zur Laufzeit frei gewählt wird,
- ein Löschen ohne Liste dessen, was gelöscht werden darf, außer es entfernt nur, was der Workflow selbst angelegt hat (siehe unten),
- eine Mail, deren Empfänger aus Daten stammen,
- Daten, die aus einem früheren Run weitergegeben werden.

Wähle bei solchen Schritten **Im Chat beheben**: SubKit baut genau diese Schritte um, prüft sie ohne Live-Wirkungen und speichert einen Entwurf. Danach bestätigst du die neue Version.

**Entfernen, was der Workflow angelegt hat.** Ein Workflow, der etwas anlegt und später wieder entfernt, kann diese IDs nicht im Voraus auflisten. SubKit führt stattdessen ein Verzeichnis dessen, was jeder Workflow angelegt hat:

- Der anlegende Schritt nennt, wo die eine neue ID in seiner Antwort steht, zum Beispiel `records_created: {"id_path": "id"}`. Er braucht einen Connector und `POST` oder `PUT` an einen festen Pfad ohne Platzhalter, etwa `/jobs`. Ein Schritt, der eine bestehende Ressource anspricht, kann nichts vermerken (`records_created_misplaced`), und eine Antwort mit einer Liste von IDs, etwa ein Suchergebnis, vermerkt nichts. SubKit vermerkt jede ID einmal, je Workflow, Connector, Umgebung und diesem Pfad, auch wenn sich der Run wiederholt. Der Freigabe-Dialog zeigt, welche ID der Schritt wo vermerkt.
- Der entfernende Schritt spricht `<dieser Pfad>/${…}` an, markiert diesen letzten Wert mit `{"created_by_workflow": true}` und trägt `destructive: true`, `max_retries: 0`, kein `retry_on_status` und keine `pagination`, damit die Entfernung genau einmal gesendet wird. Der Dialog sagt, dass dieser Wert nur eine ID sein darf, die der Workflow selbst angelegt hat. Eine unter `/jobs` angelegte ID lässt sich nur unter `/jobs` entfernen.
- Bevor die Entfernung gesendet wird, prüft SubKit das Verzeichnis. Eine ID, die der Workflow nicht angelegt hat oder in einer anderen Umgebung angelegt hat, wird mit `delete_target_not_created_by_workflow` abgelehnt, und nichts wird gesendet.
- Eine ID wird höchstens einmal entfernt. Wiederholt sich die Entfernung, durch einen erneuten Versuch oder einen späteren Run, sendet SubKit nichts, und der Schritt gelingt mit genau der Ausgabe der ersten Entfernung. Nur das Audit-Protokoll und die Logs kennzeichnen sie als wiederholt und nennen den Run und Schritt, die die ID entfernt haben; ein sensibler Workflow speichert diese Ausgabe versiegelt. Eine Entfernung, die bestätigt wurde, bevor SubKit solche Ausgaben gespeichert hat, wird ohne Ausgabe wiederholt und sendet weiterhin nichts. Bleibt der Ausgang einer Entfernung unklar, etwa nach einer Zeitüberschreitung oder einem Serverfehler, lehnt SubKit jede weitere Entfernung dieser ID mit `delete_target_outcome_unknown` ab. Prüfe dann das Zielsystem.
- Ein Probe-Run hält beide Schritte zurück und vermerkt nichts.

### Erneut ausführen

1. Wähle auf der Workflow-Seite **Jetzt ausführen**.
2. Fülle das Formular aus, wenn der Workflow Eingaben verlangt. Alle Eingaben auf einmal tippst du unter **Alle Eingaben als Text** ein.
3. Wähle **Starten**, um zu bestätigen. Bei einer bestätigten Version sagt der Dialog **Läuft im Echtbetrieb mit der bestätigten Version v… Seine Schreibzugriffe gehen ohne weitere Rückfrage raus.**
   Ohne Bestätigung heißt der Button **Probe-Run starten**. **Echtbetrieb bestätigen** daneben öffnet den Freigabedialog: Prüfe **Umgebung** sowie **Operationen und externe Ziele** und wähle **Freigeben**.

Du siehst **Run gestartet**. Ist der Button nicht verfügbar, nennt der Hinweis den Grund, zum Beispiel
**Schalte den Workflow vor dem Starten ein.** Auf der Seite eines beendeten Runs startet **Erneut starten** dieselbe Version noch einmal.

**Zurückgehaltene Runs.** Ein Run, dessen Schreibzugriffe zurückgehalten wurden, steht im Verlauf als **Gehalten · nichts geschrieben**. Er zählt nie als erfolgreich und fließt nicht in die Erfolgsquote ein. Sobald deine Bestätigung seine Version deckt, bietet die Seite des Runs **Jetzt senden** an: Ein Klick sendet die zurückgehaltenen Schreibzugriffe einmal.

### Das Ergebnis prüfen

1. Öffne auf der Workflow-Seite den Tab **Verlauf**.
   Der neueste Run steht oben, mit seinem Status. **Erfolgreich** heißt, der Run ist durchgelaufen.
2. Klicke auf den Run.
   Du siehst jeden Schritt mit seiner Ausgabe. Ein fehlgeschlagener Schritt zeigt **Fehler in Schritt „…“** mit der Ursache.

   ![Erfolgreicher Run von „CRM contact sync“ mit einem Schritt „Dienst abfragen“, dem Auftraggeber „API“ und den eingeklappten Abschnitten „Warum erlaubt“ und „Technische Angaben“](images/first-workflow-run-result.de.webp)

3. Optional: Wähle **Im Audit-Trail**, um zu sehen, wer den Run gestartet und bestätigt hat.

Bei vertraulichen Workflows (`execution_privacy: sensitive`) steht beim Ergebnis „Dieses Ergebnis ist vertraulich und verschlüsselt gespeichert.“ Nur wer den Run gestartet hat, öffnet es mit **Ergebnis anzeigen**. Über die HTTP-API liest dieselbe Person es mit `GET /v1/executions/{id}/result`.

### Einen einzelnen Schritt ausprobieren

Du kannst einen Schritt allein laufen lassen, etwa nachdem du ihn geändert hast. Lesende Zugriffe laufen gegen die echten Systeme. Alles, was schreibt, wird zurückgehalten und nicht gesendet.

1. Klappe auf der Workflow-Seite **Aufbau** auf und klicke auf den Schritt.
2. Wähle unter **Probe-Run** die **Eingabe**. **Aus dem letzten Run** nutzt, was die Schritte davor im letzten Run geliefert haben. Unter **Eigene Werte** gibst du die früheren Ergebnisse als JSON ein: ein Eintrag je früherem Schritt, benannt nach seinem Schritt-Schlüssel, mit dem Ergebnis unter `data`.
3. Wähle **Probe-Run dieses Schritts**. Zum Abbrechen wähle **Probe-Run stoppen**.
4. Lies das Ergebnis. **Run öffnen** zeigt den ganzen Run.

| Was du liest | Bedeutung |
| --- | --- |
| „Der Schritt war erfolgreich.“ | Das Ergebnis steht darunter, mit **Rohantwort** und **Anfrage**. |
| „Der Schritt schreibt und wurde deshalb zurückgehalten. Es wurde nichts gesendet.“ | Der Schritt würde etwas in einem anderen System ändern. Im Probe-Run sendet er nichts. |
| „Der Schritt ist fehlgeschlagen.“ | Der Fehler steht darunter. |
| „Der Probe-Run konnte nicht starten.“ | Der Schritt ließ sich nicht starten. |

Gut zu wissen:

- Ein Probe-Run endet spätestens nach 60 Sekunden.
- Bei vertraulichen Workflows (`execution_privacy: sensitive`) fehlt der Probe-Run, ebenso wenn deine Rolle den Workflow nicht starten darf.
- Über die HTTP-API startet `POST /v1/executions` mit `"source": "step"` und dem Schritt unter `step` einen solchen Probe-Run. Er braucht `workflow:run`. Schreibende Zugriffe werden immer zurückgehalten. Die Antwort kommt sofort mit `execution_id`. Das Ergebnis liest du mit `GET /v1/executions/{id}`, stoppen kannst du ihn mit `POST /v1/executions/{id}/cancel`.

### Wenn etwas nicht klappt

| Was du siehst | Was du tust |
| --- | --- |
| Das Ergebnis des Runs ist mit **Ergebnis des Probe-Runs – nicht geschrieben** überschrieben | Die Version ist noch nicht bestätigt. Folge „Einmal bestätigen“. |
| „Nicht gestartet (…): Für diesen Run gibt es keine gültige Freigabe.“ | Die Bestätigung fehlt oder wurde widerrufen. Bitte im Chat darum, den Workflow auszuführen, oder wähle auf der Workflow-Seite **Echtbetrieb bestätigen**. |
| **Gehalten · nichts geschrieben** | Die Schreibzugriffe wurden zurückgehalten. Öffne den Run und wähle **Jetzt senden**, sobald deine Bestätigung die Version deckt. |
| „… muss neu verbunden werden“ | Öffne den Connector unter **Einstellungen** › **Konnektoren** und wähle **Neu anmelden**. |
| **Du darfst diesen Workflow nicht starten.** | Bitte eine Administratorin oder einen Administrator um eine Rolle, die Workflows starten darf. |
| Ein Schritt ist fehlgeschlagen | Öffne den Run, lies den Fehler und beschreibe ihn im selben Chat. SubKit schlägt eine Korrektur vor, die du erneut prüfst. |

### Dasselbe im Terminal

Mit der Kommandozeile `subkit` legst du Workflows mit `subkit workflows create` an, änderst sie mit `subkit workflows update` und planst sie mit `subkit schedules create` ein.
Braucht ein Schritt einen Umbau vor der Freigabe, melden diese Befehle `automation: repair required`.
Runs prüfst du so:

```bash
subkit executions list --limit 5
subkit executions steps <run-id>
subkit executions result <run-id>
```

`subkit workflows run <workflow-slug> --follow` startet einen weiteren Run und zeigt seine Schritte live.
Mehr steht in „Die subkit-CLI auf deinem Rechner verwenden“.
