---
slug: reference-vault
title: Referenz: der Tresor
summary: Lege API-Keys, Logins, Karten, Bankkonten und andere private Daten im Tresor ab, nutze sie per Handle in Workflows und beim Namen im Browser und sieh, wer sie wann genutzt hat.
section: reference
order: 10
audience: public
---
## Referenz: der Tresor

Der Tresor ist der eine Ort für alle Geheimnisse deines Workspace: API-Keys, Logins mit Einmalcodes, Zahlungskarten, Bankkonten, Ausweisdaten, Adressen, sichere Notizen und die Zugänge deiner Connectors.
Ein Workflow oder eine Browser-Aufgabe nennt einen Eintrag nur beim Namen. Den Wert setzt SubKit erst ein, wenn ein freigegebener Run den Schritt ausführt oder wenn du die Anmeldung oder Zahlung freigibst. Die KI sieht ihn nie.

### Gemeinsame Übersicht

`subkit vault list` zeigt persönliche Einträge und die für dich sichtbaren Geheimnisse des Arbeitsbereichs. Dazu gehören Schlüssel für benannte KI-Verbindungen, aktive KI-Einstellungen des Arbeitsbereichs, Slack-Bot-Tokens und ausgehende OAuth-Verbindungen. Mit `--source ai_connection` filterst du nach KI-Verbindungen und mit `--scope person` nach deinen eigenen Einträgen. Jeder Eintrag nennt die API-Adresse des zuständigen Dienstes in `manage_path`. Ablauf, letzte Nutzung und Refresh-Zeitpunkte erscheinen, wenn der Dienst diese Daten erfasst. Dieselbe Übersicht erreichst du über `GET /v1/vault/overview` und im MCP-Werkzeug `list_vault_items` mit `overview: true`. Wer die instanzweiten Einstellungen lesen darf, sieht zusätzlich die dort hinterlegten KI- und Kanalschlüssel. Mit `--scope instance` lassen sich diese getrennt auflisten. Die gemeinsame Übersicht als JSON erhältst du mit `subkit vault list --overview --json`.

Unter **Nur ich** zeigt der Filter **Gerätetresor** die Systemschlüssel deiner verbundenen Desktop-Geräte. Die beiden Schlüssel der lokalen Engine siehst du in ihrem eigenen Arbeitsbereich. Dafür brauchst du Leserechte für Tresor und Geräte. Im Terminal erhältst du dieselbe Liste mit `subkit vault list --source device`.

### Was im Tresor liegt

| Art | Wofür | Felder |
| --- | --- | --- |
| Secret | ein API-Key oder Token, den mehrere Workflows brauchen | `token` |
| Login | Benutzername und Passwort, optional ein Schlüssel für Einmalcodes (TOTP) und die Websites, zu denen er gehört | `username`, `password`, `totp_seed` |
| Karte | eine Zahlungskarte, nie ihre CVV | `number`, `exp_month`, `exp_year`, `holder` |
| Bankkonto | ein Konto für Überweisungen und Lastschriften | `iban`, `bic`, `holder` |
| Identität | ein Ausweisdokument oder persönliche Daten | `full_name`, `birth_date`, `document_type`, `document_number`, `nationality` |
| Adresse | eine Postanschrift mit Telefon und E-Mail | `name`, `line1`, `line2`, `postal_code`, `city`, `region`, `country`, `phone`, `email` |
| Sichere Notiz | ein privater Text | `text` |
| Connector-Zugang | der Zugang eines Connectors, angelegt beim Verbinden | je nach Anmeldeart |
| Template-Client | der OAuth-Client einer Connector-Vorlage | `client_id`, `client_secret` |

Secrets, Logins, Karten, Bankkonten, Identitäten, Adressen und Notizen legst du im Tresor an und änderst sie dort. Connector-Zugänge und Template-Clients änderst du am Connector. Im Tresor siehst du sie, deckst sie auf oder löschst sie.

SubKit prüft die Werte beim Speichern:

- **Karte:** Die Nummer muss die Luhn-Prüfung bestehen, und das Ablaufdatum muss in der Zukunft liegen. Die Marke erkennt SubKit selbst.
- **Bankkonto:** Die IBAN braucht eine gültige Prüfsumme, und eine BIC muss das richtige Format haben.
- **Login:** Der Schlüssel für Einmalcodes ist ein Base32-Schlüssel oder ein `otpauth://`-Link mit 6 Ziffern, 30 Sekunden und SHA1. Jede Website ist ein Origin wie `https://members.example.com`. Einfaches `http` gilt nur für Adressen auf deinem eigenen Gerät.

Jeder Eintrag hat einen Namen aus Kleinbuchstaben, Ziffern, `-` und `_`, zum Beispiel `crm-token`. Der Name ist zugleich das Handle. Er gilt pro Umgebung: `crm-token` in Test und `crm-token` in Produktion sind zwei Einträge.

### Für wen ein Eintrag gilt

| Bereich | Wer ihn sieht | Wann sein Wert eingesetzt wird |
| --- | --- | --- |
| Workspace | alle mit `vault:read`, nur Metadaten | in jedem freigegebenen Run des Workspace |
| Nur ich | nur du | nur in Runs, die du startest |
| Dieses Gerät | du siehst die Metadaten, solange das Gerät verbunden ist | nie in Workflows; er bleibt auf dem Gerät |

Karten, Bankkonten und Identitäten sind immer „Nur ich“. Im Bereich Workspace lehnt SubKit sie ab, und niemand sonst kann sie nutzen, auch kein Admin.

Geräteeinträge legt SubKit Desktop selbst an, zum Beispiel den Schlüssel, mit dem sich das Gerät beim Server ausweist. Sie liegen verschlüsselt in der sicheren Ablage des Betriebssystems und verlassen das Gerät nie.

### Einen Eintrag in einem Workflow nutzen

Schreib das Handle in einen Header, einen Query-Wert, ein `form`-Feld oder den Body eines Request-Schritts mit Connector:

```json
{
  "id": "contacts",
  "kind": "request",
  "connector_id": "<crm-connector-id>",
  "method": "GET",
  "path": "/contacts",
  "headers": { "authorization": "Bearer ${secret.crm-token}" },
  "query": { "account": "${secret.crm-account}" },
  "boundary": { "variables": {}, "max_body_bytes": 0, "max_calls": 1 }
}
```

| Schreibweise | Bedeutung |
| --- | --- |
| `${secret.crm-token}` | der Token eines Workspace-Secrets |
| `${secret.erp.username}`, `${secret.erp.password}` | die Felder eines Logins |
| `${secret.me.crm-token}` | dein eigener Eintrag „Nur ich“ |

Diese Regeln gelten immer:

- **Die Freigabe nennt die Einträge.** Sie zeigt „Nutzt aus dem Tresor: crm-token, …“ und bindet die Namen, nie die Werte. Nutzt eine neue Version einen weiteren Eintrag, braucht sie eine neue Freigabe. Weniger Einträge übernehmen die Freigabe.
- **Nur in freigegebenen Runs.** In Entwürfen, Probe-Runs und zurückgehaltenen Schritten bleibt das Handle unaufgelöst (`secret_withheld`), und es wird nichts gesendet.
- **Nur zum eigenen Connector.** Ein Schritt mit Tresor-Wert darf nur an den Origin seines Connectors gehen. Jede andere Adresse bricht mit `credential_boundary_violation` ab, bevor etwas gesendet wird.
- **Nur in Header, Query, Form und Body.** In Pfad, URL, einer GraphQL-Abfrage oder einem MCP-Aufruf wird ein Handle nie aufgelöst; in Pfad oder URL stoppt der Schritt, bevor etwas gesendet wird.
- **Überall dieselben Regeln.** Ein Handle in Query, einem Form-Feld oder Body wird genauso aufgelöst, unkenntlich gemacht und freigegeben wie eines im Header. Ein Query-Wert darf festen Text um ein Handle enthalten, aber keinen anderen Platzhalter. Die Freigabe prüft, dass der Schlüssel gesendet wird, nicht seinen Wert; eine Rotation braucht deshalb keine neue Freigabe.
- **Fehlt der Eintrag, scheitert der Schritt** mit `placeholder_unresolved`, und nichts wird gesendet.

In Workflow-Requests lassen sich nur Secrets und Logins nutzen. Karten, Bankkonten, Identitäten, Adressen und Notizen haben kein Handle für Requests. Logins und Karten nutzt du im Browser, siehe [Mit dem Tresor im Browser anmelden und bezahlen](setup.md#mit-dem-tresor-im-browser-anmelden-und-bezahlen).

### Was die KI und die Aufzeichnung sehen

Die KI, der Chat, MCP und die subkit-CLI bekommen Namen, Art, Bereich, Umgebung, Version und letzte Nutzung, aber nie den Wert. Für die neuen Arten bekommen sie zusätzlich eine maskierte Übersicht:

| Art | Was angezeigt wird |
| --- | --- |
| Login | die ersten zwei Zeichen des Benutzernamens, ob ein Schlüssel für Einmalcodes gespeichert ist, die Websites |
| Karte | Marke, die letzten vier Ziffern und Ablauf, zum Beispiel „Visa •••• 4242, 12/2030“ |
| Bankkonto | die letzten vier Zeichen der IBAN und das Land |
| Identität | eine kurze Bezeichnung |
| Adresse | Stadt und Land |
| Sichere Notiz | nur den Namen |

Eine Kartennummer, IBAN, CVV oder einen Einmalcode, den du in einen Chat tippst, hält SubKit zurück, bevor die KI die Nachricht liest. Im Chat steht dann `***REDACTED:card***`, `iban`, `cvv` oder `otp` an seiner Stelle.
Ergebnis, Fehlermeldung, Log und Audit-Trail eines Runs enthalten den Wert nicht. SubKit ersetzt ihn, auch URL- oder JSON-kodiert, durch `***redacted***`.

### Rotation

**Wert ersetzen** im Tresor oder `subkit vault rotate` speichert einen neuen Wert und erhöht die Version. Der nächste Run nutzt ihn. Die Freigabe des Workflows bleibt gültig, weil sie das Handle bindet und nicht den Wert.
Den Master-Schlüssel der Engine (`MASTER_KEY`) kannst du nicht mehr wechseln, sobald der Tresor einen Eintrag enthält. Der Offline-Befehl `--rewrap-master-key` deckt nur die gespeicherten Einstellungsgeheimnisse ab und lehnt ab, sobald es weitere verschlüsselte Daten gibt. Behalte in diesem Fall den bisherigen `MASTER_KEY`.

### Aufdecken und Aktivität

**Aufdecken** zeigt dir den Wert für kurze Zeit, `subkit vault reveal <id> --yes` gibt ihn im Terminal aus. Jedes Aufdecken steht im Audit-Trail.
Bei einer Karte oder einem Bankkonto musst du dich außerdem in den letzten 5 Minuten angemeldet haben. Sonst bittet SubKit dich zuerst um eine neue Anmeldung. Eine CVV gibt es bei einer Karte nie aufzudecken, weil SubKit sie nie speichert.
Die Aktivität eines Eintrags zeigt, wann er angelegt, genutzt, aufgedeckt, rotiert oder gelöscht wurde. Bei einer Nutzung stehen Run und Schritt dabei.

### Rechte

| Recht | Standard | Erlaubt |
| --- | --- | --- |
| `vault:read` | alle Rollen | Workspace-Einträge sehen, ohne Werte |
| `vault:write` | Admin | Einträge anlegen und beschreiben |
| `vault:rotate` | Admin | Werte ersetzen |
| `vault:delete` | Admin | Einträge löschen |
| `vault:reveal` | Admin | Werte von Workspace-Einträgen aufdecken |
| `vault:use` | Mitglied | Workspace-Logins im Browser nutzen |

Deine Einträge „Nur ich“ verwaltest du immer selbst, auch ohne diese Rechte.

### Im Cockpit, mit subkit und per MCP

- **Cockpit:** Einstellungen › Tresor.
- **subkit:** `subkit vault list`, `show`, `add`, `rotate`, `reveal`, `refresh`, `rm`, `attach` und `connector`. `add` und `rotate` lesen den Wert von stdin oder aus einer verdeckten Eingabe, nie aus Argumenten.
- **MCP:** `list_vault_items` und `get_vault_item` liefern nur Metadaten.
- **HTTP:** `/v1/vault`, siehe die HTTP-API.

### Import

Logins mit ihren Schlüsseln für Einmalcodes und Websites importierst du aus einem CSV-Export von Chrome, 1Password oder Bitwarden: **Einstellungen › Tresor › CSV importieren** im Cockpit. SubKit zeigt dir zuerst eine Vorschau mit dem, was es gefunden hat; danach importierst du die neuen Einträge. Einträge, deren Name schon vergeben ist, werden übersprungen. Karten und andere Arten werden nicht importiert.

### Grenzen

- **Keine CVV.** SubKit speichert den Sicherheitscode einer Karte nie. Du gibst ihn bei jeder Zahlung in der Freigabe ein.
- **Keine PCI-DSS-Zertifizierung.** SubKit ist nicht nach PCI DSS zertifiziert und erhebt keinen solchen Anspruch. Lege Karten nur für deine eigenen Zahlungen im Browser ab, nie Karten deiner Kundschaft.
- Der Tresor schützt Werte mit AES-GCM und dem `MASTER_KEY` der Engine. Wer die Datenbank und den `MASTER_KEY` hat, kann sie öffnen.

### Sicherung und Umzug

Eine Sicherung des Servers braucht die Datenbank und den `MASTER_KEY`. Ohne ihn lassen sich die Werte nicht öffnen.
Ein Paket oder ein Umzug in einen anderen Workspace nimmt nur Namen und Metadaten mit, nie Werte. Einen Klartext-Export gibt es nicht.
