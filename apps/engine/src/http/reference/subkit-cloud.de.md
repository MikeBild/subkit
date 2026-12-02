---
slug: subkit-cloud
summary: Nutze SubKit im Browser, ohne einen eigenen Server zu betreiben.
section: start
path_choice: hosting
order: 2
audience: public
---
## SubKit Cloud nutzen

> Cloud (Preview, offene Registrierung)

Mit SubKit Cloud läuft SubKit für dich. Du installierst nichts und betreibst keine eigene Engine.
Du meldest dich im Browser an und arbeitest im Cockpit deines Arbeitsbereichs.

### Kurz und knapp

1. Öffne `https://subkit-cloud.mikebild.dev` und wähle **Mit Konto anmelden**.
2. Wähle beim Anmeldedienst **Konto anlegen**, gib deine E-Mail-Adresse und ein Passwort ein und bestätige deine Adresse mit dem Link aus der E-Mail.
3. Nach der Bestätigung führt dich der Link zurück zu SubKit. Melde dich an, um deinen Arbeitsbereich einzurichten.
4. Gib deinen Namen, einen Namen für deinen Arbeitsbereich und deine Zeitzone an.
5. Probiere das Beispiel mit fiktiven Daten aus. Zeigt der Chat ein Testkontingent an, kannst du auch eine eigene Frage stellen.
6. Verbinde später deinen eigenen KI-Anbieter, wenn du weiterarbeiten möchtest.

Hat dich jemand in einen bestehenden Arbeitsbereich eingeladen? Dann öffne stattdessen den Einladungslink, wie unter „Einem Arbeitsbereich beitreten“ beschrieben.

### Was du brauchst

- Ein Konto beim Anmeldedienst deines Arbeitsbereichs. Du legst es bei der ersten Anmeldung selbst an.
- Einen Einladungslink zu einem bestehenden Arbeitsbereich, falls du keinen eigenen anlegen möchtest.
- Die Adresse `https://subkit-cloud.mikebild.dev`. Die Adresse führt dich direkt ins Cockpit.

### Zugang erhalten

Es gibt zwei Wege in SubKit Cloud: Du trittst einem Arbeitsbereich bei, in den dich jemand eingeladen hat, oder du legst einen eigenen an.

#### Einem Arbeitsbereich beitreten

Eine Administratorin oder ein Administrator lädt dich unter **Personen & Rechte** > **Person einladen** ein und gibt dir den Einladungslink weiter.
SubKit verschickt keine E-Mail.

1. Öffne den Einladungslink.
2. Wähle **Anmelden und beitreten**.
3. Melde dich beim Anmeldedienst mit der E-Mail-Adresse an, für die die Einladung gilt.
4. Prüfe deinen Namen und wähle **Beitreten**.

Der Link funktioniert nur einmal, nur für diese Adresse und bis zu dem Datum, das die Seite zeigt.
Funktioniert er nicht mehr, bitte die Person, die dich eingeladen hat, um einen neuen.

#### Einen eigenen Arbeitsbereich anlegen

Hast du noch kein Konto, legst du es beim Anmeldedienst an. Nach der ersten Anmeldung zeigt SubKit eine Willkommensseite.

1. Öffne `https://subkit-cloud.mikebild.dev` und wähle **Mit Konto anmelden**.
2. Wähle **Konto anlegen**, gib deinen Namen, deine E-Mail-Adresse und ein Passwort mit mindestens 12 Zeichen ein und wähle **Konto anlegen**.
3. Bestätige deine Adresse über den Link in der E-Mail. Er führt dich zur Anmeldung bei SubKit.
4. Gib auf der Willkommensseite deinen Namen, einen Namen für deinen Arbeitsbereich und deine Zeitzone an.
5. Beschreibe im Chat deine erste Aufgabe oder starte das Beispiel mit fiktiven Daten.

### Anmelden

1. Öffne `https://subkit-cloud.mikebild.dev`.
2. Wähle **Mit Konto anmelden**.
3. Melde dich beim Anmeldedienst mit deiner E-Mail-Adresse und deinem Passwort an.

Das Cockpit öffnet sich in deinem Arbeitsbereich.
Deine Sitzung endet nach 8 Stunden Inaktivität, spätestens nach 24 Stunden.

Nach der ersten Einrichtung öffnet sich der Chat für deine erste Aufgabe.

### Dein KI-Zugang

SubKit arbeitet mit dem KI-Dienst deiner Wahl. In einem neuen Cloud-Arbeitsbereich kannst du zuerst drei beantwortete Nachrichten innerhalb von sieben Tagen ausprobieren. Danach rechnet dein eigener Anbieter die Nutzung direkt mit dir ab.

Verbinde deinen Anbieter, sobald du nach dem Test weiterarbeiten möchtest:

1. Wähle **Anthropic**, **OpenAI** oder **Google**.
2. Gib den API-Schlüssel aus deinem Konto bei diesem Anbieter ein.
3. Wähle **Speichern**.

SubKit prüft den Schlüssel einmal beim Anbieter und speichert ihn verschlüsselt. Er wird nie wieder angezeigt.
Lehnt der Anbieter den Schlüssel ab, bleibt dein Arbeitsbereich erhalten. Prüfe den Schlüssel und versuche es erneut.

Personen, die du einlädst, geben nie einen Schlüssel ein. Sie arbeiten mit dem Schlüssel des Arbeitsbereichs.

So änderst du später Anbieter, Modell oder Schlüssel:

1. Öffne im Cockpit **Einstellungen** > **KI-Assistent**.
2. Wähle Anbieter und Modell oder gib einen neuen Schlüssel ein.
3. Wähle **Speichern**. SubKit prüft den neuen Schlüssel zuerst. Lehnt der Anbieter ihn ab, bleibt der hinterlegte Schlüssel aktiv.

Den KI-Zugang ändern nur die Person, der der Arbeitsbereich gehört, und Personen, die ihn verwalten.

### Konto wechseln

Beim Abmelden im Cockpit meldet SubKit dich auch beim Anmeldedienst ab.

1. Wähle im Cockpit **Abmelden**.
2. Melde dich mit dem anderen Konto neu an.

### Arbeitsbereich wechseln

Ein Arbeitsbereich enthält deine Workflows, Connectors, dein Wissen, deine Skills und Runs.
Wer in einem Arbeitsbereich arbeitet, sieht keinen anderen Arbeitsbereich.

1. Wähle im Cockpit **Arbeitsbereich wechseln**.
2. Wähle den gewünschten Arbeitsbereich.

Arbeitsbereiche, die dir gehören, sind mit **Eigener** markiert und zeigen deine Rolle als **Inhaber**.
Bei den anderen zeigt die Liste deine Rolle, etwa Administrator oder Mitglied.

### Einen Arbeitsbereich löschen

> Nach 7 Tagen sind alle Daten des Arbeitsbereichs endgültig gelöscht. Danach lassen sich die Daten nicht mehr wiederherstellen.

Nur der Inhaber kann einen Arbeitsbereich löschen.

1. Öffne im Cockpit **Einstellungen**.
2. Wähle **Arbeitsbereich löschen**.
3. Gib zur Bestätigung den Namen des Arbeitsbereichs ein.
4. Wähle **Löschen**.

Was dann passiert:

- Der Zugriff wird sofort gesperrt. Eingeladene Mitglieder verlieren ihren Zugriff.
- Sitzungen, API-Schlüssel, Einladungen und Verbindungen von MCP-Clients werden widerrufen.
- Deine anderen Arbeitsbereiche sind nicht betroffen.
- 7 Tage lang kannst du es dir anders überlegen. Melde dich erneut an und wähle **Löschung rückgängig machen**.

Hast du eine Löschung rückgängig gemacht, bleiben alte Schlüssel und Verbindungen widerrufen.
Melde die subkit-CLI und deine MCP-Clients neu an. Für den Web Clipper erstellst du einen neuen Schlüssel.

### Mit der subkit-CLI anmelden

Die `subkit`-CLI meldet dich wie das Cockpit über den Browser an.

1. Installiere die CLI:

   ```bash
   curl -fsSL https://subkit-cloud.mikebild.dev/install | bash
   ```

2. Melde dich an. Nutze die Adresse ohne `/cockpit`:

   ```bash
   subkit login --engine-url https://subkit-cloud.mikebild.dev
   ```

3. Wähle im geöffneten Browser **Mit Konto anmelden**.

Die CLI speichert danach einen persönlichen Schlüssel. Starte mit `subkit`.
Alles Weitere steht im Kapitel „Die subkit-CLI auf deinem Rechner verwenden“.

### Einen MCP-Client verbinden

KI-Clients wie ChatGPT, Claude oder Cursor können sich über MCP mit SubKit Cloud verbinden.

1. Füge in deinem Client einen entfernten MCP-Server mit der Adresse `https://subkit-cloud.mikebild.dev/mcp` hinzu.
2. Wähle in der Browser-Anmeldung, die sich öffnet, **Mit Konto anmelden**.
3. Wähle auf **Zugriff erlauben** den Button **Erlauben**.

Einen API-Schlüssel musst du nicht kopieren. Mehr dazu im Kapitel „KI-Clients per MCP anbinden“.

### Webseiten sammeln

Der Web Clipper sammelt Webseiten im **Eingang**.
Richte ihn ein, wie im Kapitel „Webseiten mit dem Web Clipper sammeln“ beschrieben.
In SubKit Cloud ist die Engine-Adresse `https://subkit-cloud.mikebild.dev`.

### Was anders ist als beim Selbstbetrieb

SubKit Cloud nutzt dieselbe Engine wie eine selbst betriebene Installation.
Einige Einstellungen verwaltet aber der Betreiber, nicht du.

- **Erste drei Nachrichten.** Wenn der Cloud-Testzugang verfügbar ist, erhält dein erster eigener Arbeitsbereich innerhalb von sieben Tagen bis zu drei beantwortete Chatnachrichten. Im Chat siehst du, wie viele noch übrig sind. Danach verbindest du deinen eigenen KI-Anbieter unter **Einstellungen** > **KI-Assistent**.
- **Eigener KI-Zugang.** Dein eigener Anbieter gilt für deinen Arbeitsbereich und alle weiteren Chatnachrichten sowie KI-Schritte. Der Betreiber legt die weiteren Limits fest.
- **Die eingebaute Websuche läuft über deinen Schlüssel.** Mit einem Anthropic-Modell kann der Assistent die eingebaute Websuche des Modells nutzen.
  Anthropic rechnet jede Suche mit dir ab. Der Betreiber kann das für alle Arbeitsbereiche abschalten.
- **Nur öffentliche Adressen.** Connectors erreichen nur Dienste im öffentlichen Internet.
  Adressen in einem privaten Netz, etwa `localhost` oder ein interner Firmenserver, sind gesperrt.
- **Slack und Google Chat sind gesperrt.** Chat-Arbeitsbereiche auf diesen Plattformen bleiben gesperrt,
  bis bestätigt ist, wem der Arbeitsbereich gehört. Nutze stattdessen den Chat im Cockpit.
- **API-Schlüssel nur für Werkzeuge.** API-Schlüssel funktionieren weiter für die subkit-CLI, den Web Clipper,
  die HTTP-API (Bearer) und MCP-Clients mit Schlüssel. Die Browser-Anmeldung mit einem API-Schlüssel
  gibt es nur bei selbst betriebenen Installationen ohne Anmeldeanbieter.
- **Export als Paket.** Du kannst deine eigenen Workflows, Connectors, Skills, Zeitpläne, Quellen und Dateien als Paket exportieren und in eine andere Engine importieren.
  Zugangsdaten, Freigaben und der Run-Verlauf sind nicht enthalten. Siehe „Die subkit-CLI auf deinem Rechner verwenden“.

### Limits und ihre Meldungen

Jeder Arbeitsbereich hat Limits. Die Werte legt der Betreiber fest.
Erreichst du eines, zeigt SubKit eine Meldung. Die meisten dieser Meldungen erscheinen auf Englisch; die Tabelle zitiert sie wörtlich.

| Was du siehst | Was du tust |
| --- | --- |
| "Too many requests. Try again shortly." | Zu viele Anfragen in kurzer Zeit. Warte kurz und versuche es erneut. |
| "The monthly request allowance is exhausted." | Das Anfragekontingent des Monats ist aufgebraucht. Warte auf den nächsten Monat oder wende dich an den Betreiber. |
| "The workspace storage allowance for files and saved content is exhausted. Retained content remains charged until physical cleanup succeeds." | Der Speicher ist voll. Lösche Dateien und gespeicherte Inhalte, die du nicht mehr brauchst, oder wende dich an den Betreiber. |
| "The workspace resource limit is exhausted. Ask the engine operator to review retained resources." | Zu viele Ressourcen. Lösche Workflows oder Connectors, die du nicht mehr brauchst, oder wende dich an den Betreiber. |
| "Für diesen Arbeitsbereich ist noch kein KI-Zugang eingerichtet. Trag unter Einstellungen → KI-Assistent deinen Anbieter und deinen API-Schlüssel ein." (im Chat) | Die drei ersten Nachrichten sind verbraucht oder der Testzeitraum ist vorbei. Hinterlege Anbieter und Schlüssel unter **Einstellungen** > **KI-Assistent**. |

### Wenn etwas nicht klappt

| Was du siehst | Was du tust |
| --- | --- |
| Der Einladungslink oder die Anmeldung funktioniert nicht | Melde dich mit der E-Mail-Adresse an, für die die Einladung gilt. Ist der Link abgelaufen, bitte um einen neuen. Ist er schon benutzt, gibt es dein Konto bereits: Melde dich an. |
| Du hast dein Passwort vergessen | Neue Links zum Zurücksetzen oder Bestätigen führen automatisch zu SubKit und starten die Anmeldung. Ältere Links behalten ihr bisheriges Rückkehrverhalten: Kehre zum Browserfenster mit SubKit zurück oder öffne `https://subkit-cloud.mikebild.dev` und wähle **Mit Konto anmelden**. |
| Du willst ein anderes Konto nutzen | Folge „Konto wechseln“. |
| Du wirst unerwartet abgemeldet | Deine Sitzung ist nach 8 Stunden Inaktivität oder 24 Stunden abgelaufen. Melde dich erneut an. |
| `subkit login` oder der MCP-Client kann sich nicht verbinden | Nutze `https://subkit-cloud.mikebild.dev` und `https://subkit-cloud.mikebild.dev/mcp`, ohne `/cockpit`. |
