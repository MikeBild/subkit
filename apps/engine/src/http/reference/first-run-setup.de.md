---
slug: first-run-setup
summary: Lege nach dem ersten Start Admin-Konto und Arbeitsbereich an.
section: start
order: 4
audience: operator
---
## Erstes Setup

Öffne mit `docker compose logs engine` das Startprotokoll. Beim ersten Start steht dort hinter `Open` ein persönlicher Einrichtungslink, der 15 Minuten gültig ist. Wer ihn besitzt, kann den ersten Arbeitsbereich einrichten. Öffne den Link auf dem Rechner, auf dem SubKit läuft, oder über die HTTPS-Adresse deiner Instanz.

Gib den Namen des Arbeitsbereichs, deine Admin-E-Mail und ein Passwort mit mindestens zwölf Zeichen ein. Bis dein Arbeitsbereich einen KI-Anbieter verbindet oder einen Workflow speichert, bietet dir der leere Chat **Mit Beispieldaten ausprobieren** an: Ein Beispiel-Workflow läuft dann mit erfundenen Tickets, ganz ohne KI-Schlüssel. Für deinen ersten freien KI-Auftrag verbindest du einen Anbieter unter **Einstellungen → KI & Modelle**.

Mit „Schlüssel sichern“ lädst du den Tresorschlüssel als Datei herunter. Bewahre sie getrennt vom Server an einem geschützten Ort auf. Zusammen mit der Datenbanksicherung ermöglicht sie das Entschlüsseln der gespeicherten Geheimnisse. Nach der Einrichtung bist du im Cockpit angemeldet und kannst die erste Aufgabe ausprobieren. Später wählst du **Mit E-Mail und Passwort anmelden** und gibst den Arbeitsbereich, deine Admin-E-Mail und dieses Passwort ein.

### Für Automatisierung

Die CLI verwendet denselben einmaligen Token und gibt einen API-Schlüssel für das Systemkonto aus.

Gib bei Skripten mit `subkit init --defaults` den Anbieter über `--llm-provider` an. Für ein Gateway kannst du das Protokoll mit `--llm-protocol` setzen. Setze vor dem Beispiel `LLM_API_KEY` in deiner Shell. Wenn du zunächst ohne KI starten willst, lässt du die `--llm-*`-Optionen weg.

```bash
docker compose exec engine subkit init \
  --token "$(docker compose logs engine 2>&1 | grep -oE 'subkit init --token [a-f0-9]{64}' | tail -1 | cut -d' ' -f4)" \
  --admin-email you@example.com \
  --tenant-name "My Org" \
  --llm-provider anthropic \
  --llm-api-key "$LLM_API_KEY"
```

Ersetze die E-Mail-Adresse, den Namen und den Schlüssel durch deine Werte.
`subkit init` prüft den Schlüssel mit einem kleinen Testaufruf, bevor es etwas speichert.
Lehnt der Anbieter ihn ab, stoppt das Setup ohne gespeicherte Daten. Derselbe Token funktioniert beim nächsten Versuch.

Wartet die Einrichtung auf eine Engine-Replik, führe den Befehl erneut mit demselben Arbeitsbereich und derselben Admin-E-Mail aus, sobald die Engine wieder verfügbar ist. SubKit setzt die Einrichtung fort. Bei identischem KI-Zugang verwendet es die schon gespeicherte Revision. Den Admin-Schlüssel erhältst du, sobald die Konfiguration aktiv ist.

Öffne `http://localhost:3000` im Browser. Die Adresse führt direkt ins Cockpit unter `/cockpit`.
Die Übersicht der Engine mit allen Adressen für Werkzeuge und KI-Clients findest du unter `/engine`.
Ist kein Anmeldeanbieter eingerichtet, meldest du dich mit einem persönlichen API-Schlüssel an.
Der Schlüssel, den `subkit init` ausgibt, gehört einem Systemkonto. Er funktioniert für die API und die CLI, aber nicht für die Anmeldung im Cockpit.
Stelle dir stattdessen einen persönlichen Admin-Schlüssel aus:

```bash
docker compose exec engine engine --issue-admin-key --tenant my-org
```

Der Tenant-Slug ist dein Workspace-Name in Kleinbuchstaben mit Bindestrichen, aus „My Org“ wird also `my-org`.
Füge den ausgegebenen `wf_live_…`-Schlüssel bei der API-Schlüssel-Anmeldung im Cockpit ein.
Danach baust du mit „Dein erster Workflow“ deinen ersten Workflow.

