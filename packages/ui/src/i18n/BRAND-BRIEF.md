# Brand Brief – SubKit (Cockpit und Desktop)

Minimaler Brief für `microcopy-ux`, `du-sie-check` und `typografie-de`. Gilt für jede Oberflächen-Copy in `apps/cockpit/src/lib/i18n/*.ts`, `packages/ui/src/i18n/*` und `apps/desktop/src/shared/i18n.ts`. Regelwerk dahinter: „Ruhige Oberfläche“ (R1–R8); die Textregeln R5 und R8 stehen unten und werden von `apps/cockpit/src/lib/i18n-budget.test.ts` und `i18n-glossary.test.ts` geprüft.

- **Produkt:** SubKit führt Workflows aus, die Personen freigeben. Cockpit (Web) und Desktop-App teilen sich Begriffe und Ton.
- **Anrede:** durchgehend **du**, auch in Fehlern, Tooltips, Dialogen und Benachrichtigungen. Nie „Sie“, nie „man“.
- **Sprachen:** Deutsch ist die Quelle, Englisch steht gleichwertig daneben. Jeder Schlüssel ändert sich in beiden Sprachen.
- **Ton:** klar, kurz, freundlich-sachlich. Ein Satz, ein Gedanke. Aktiv („SubKit speichert …“), kein Amtsdeutsch, keine Ausrufezeichen, keine Floskeln.
- **Typografie:** `„…“`, Gedankenstrich `–` mit Leerzeichen, DIN 5008 (1.000,00 €, 20 %, 04.12.2026, 14:30 Uhr).
- **Fehler und Leerzustände:** sagen, was passiert ist, und nennen den nächsten Schritt. Nie dem Menschen die Schuld geben, kein Rohtext der Engine im Satz.

## Textbudget (R5)

- **Seiten-Intro:** höchstens 1 Satz und nur, wenn der Titel nicht reicht.
- **Feldhinweis (sichtbar):** nur vor einer Aktion mit Folgen („Gilt für den ganzen Arbeitsbereich.“). Alles andere steht hinter dem „?“ (`ContextHelp`).
- **Label:** kurze Aussage, keine Frage („Name“, „Darstellung“, „Zeitzone“).
- **Keine Wiederholung:** Ein Hinweis wiederholt nie sein Label, ein Intro zählt nie die Abschnittstitel darunter auf. Jede Aussage steht einmal; gleiche Sätze teilen sich einen Schlüssel (`common.*`).

## Begriffe (R8)

- **In Ebene 1–2 versteckt** (Wirkung beschreiben statt Begriff nennen; nur in „Details“): Engine, Token, JSON, Schema, HTTP, MCP, OAuth, Origin, Port, Payload, Slug, ID, Header.
- **Produktnomen, bleiben englisch:** Connector, Run, Workflow, Skill, Webhook. Ebenso Fachbegriffe wie Prompt. In deutschen Komposita mit Bindestrich: „Connector-Vorlage“, „Probe-Run“.
- **Nie eindeutschen:** kein „Konnektor“, kein „Lauf“/„Probelauf“, keine „Textbausteine“ für Tokens. Wo der Begriff nötig ist, bleibt er englisch, sonst fällt er weg.
- **Eine Bezeichnung für die dritte Ebene:** „Details“ / “Details”, als leise Aufklappzeile (kleine Schrift, gedämpft, kleiner Pfeil, keine Überschrift). Steht auf demselben Screen schon ein „Details“, heißt sie „Weitere Details“ / “More details”.

## Glossar (verbindlich, geprüft in `i18n-glossary.test.ts`)

| Begriff | Festlegung |
|---|---|
| Freigabe / Freigeben | Freigabe = dauerhafte Erlaubnis für einen Workflow. „Freigeben“ als Verb nur dafür. Einmalig: „Einmal erlauben“. |
| Übernehmen | für vorbereitete Änderungen und Korrekturen („Korrektur übernehmen“). |
| Verwerfen | für Vorschläge („Vorschlag verworfen: {name}“). |
| Pausiert / Automatisch pausiert / Angehalten | Pausiert = eine Person hat pausiert. Automatisch pausiert = SubKit selbst. Angehalten = wartet auf eine Freigabe. |
| Einzel-Run, Probe-Run | statt „Live-Test“, „Testlauf“, „Probelauf“. |
| Arbeitsbereich | statt „Workspace“ im deutschen Text. |
| Rollen | Administrator, Mitglied, Anwender (nie „Admin“). |
| Auslöser | Zeitplan, Webhook, Manuell. |
| Ausgeschaltet | für abgeschaltete Objekte (nicht „Abgeschaltet“). |
| Ohne Zugriff | für Clients ohne Recht. |
| Tresor, Handle | Tresor speichert Zugangsdaten; ein Workflow nutzt sie über den Handle. |
| Retired | Reparatur, Ausführungsrecht, Posteingang, Kurzname, Technische Details, Technische Angaben, Admin, Secret (außer „Client-Secret“). |

## English

UI copy exists in German and English; both are equal. Rules for the English side:

- **Address:** “you”, never “the user” or “one”.
- **Tone:** the same as German: clear, short, active. One sentence, one thought. No exclamation marks, no filler.
- **Spelling and typography:** US spelling (“color”, “canceled”, “summarize”). Curly quotes “…”, en dash – with spaces.
- **Budget and terms:** R5 and R8 apply unchanged. Hidden in layers 1–2: engine, token, JSON, schema, HTTP, MCP, OAuth, origin, port, payload, slug, ID, header. Product nouns: Connector, Run, Workflow, Skill, Webhook. Never “text pieces” for tokens.
- **Glossary:** Freigabe → approval, Freigeben → Approve, Einmal erlauben → Allow once, Übernehmen → Apply, Verwerfen → Discard, Pausiert → Paused, Angehalten → On hold, Arbeitsbereich → workspace, Tresor → vault, Details → Details, Ohne Zugriff → No access.
