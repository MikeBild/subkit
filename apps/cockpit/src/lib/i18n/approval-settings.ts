export const approvalSettingsEn = {
  "approvalSettings.rules.title": "Your rules",
  "approvalSettings.rules.hint":
    "A rule confirms matching writes for you, in chat and in saved workflows. It reaches existing connectors and workflows once you add them.",
  "approvalSettings.rules.edit": "Add or change a rule",
  "approvalSettings.rules.adminOnly": "Workspace admins add and change rules.",
  "approvalSettings.offered.title": "Saved from chat",
  "approvalSettings.confirmed.title": "Confirmed workflows",
  "approvalSettings.confirmed.hint":
    "A confirmed version runs until you revoke it. A changed version asks once again.",
  "approvalSettings.confirmed.line": "Version {version} · confirmed since {date}",
  "approvalSettings.confirmed.empty": "No confirmed workflows yet.",
  "approvalSettings.confirmed.loadFailed": "Confirmed workflows could not be loaded.",
  "approvalSettings.confirmed.revokeItem": "Revoke the approval for “{name}”",
  "approvalSettings.confirmed.object": "Approval for {name}",
  "approvalSettings.confirmed.revoked": "Approval for {name} revoked",
  "approvalSettings.confirmed.revokeConsequence":
    "New runs write nothing and wait until you confirm the version again. Earlier runs stay.",
  "approvalSettings.confirmed.revokeFailed": "The approval was not revoked. Nothing changed.",
  "approvalSettings.held.title": "Held runs",
  "approvalSettings.held.hint":
    "These runs wrote nothing. Open one to send its writes once the version is confirmed.",
  "approvalSettings.held.line": "Held {date}",
  "approvalSettings.held.unnamed": "Run without a workflow",
  "approvalSettings.held.open": "Open run",
  "approvalSettings.held.empty": "No runs are waiting for you.",
  "approvalSettings.held.loadFailed": "Held runs could not be loaded.",
  "approvalSettings.places.title": "Where you can open the final card",
  "approvalSettings.places.hint":
    "In chat and the CLI, the link opens the final card in Cockpit. Its signed-in owner confirms there once.",
  "approvalSettings.places.cockpit": "Cockpit",
  "approvalSettings.places.cockpitState": "Confirm the final card here",
  "approvalSettings.places.cli": "CLI",
  "approvalSettings.places.cliState": "Link opens the final card in Cockpit",
  "approvalSettings.places.telegram": "Telegram",
  "approvalSettings.places.slack": "Slack",
  "approvalSettings.places.google_chat": "Google Chat",
  "approvalSettings.places.teams": "Microsoft Teams",
  "approvalSettings.places.linked": "Link button available since {date}",
  "approvalSettings.places.notLinked": "Connect to receive link buttons",
  "approvalSettings.places.connect": "Connect",
  "approvalSettings.places.cockpitOnly":
    "Sign-ins, credentials, payments and device access happen only in Cockpit.",
} as const;

export const approvalSettingsDe: Record<keyof typeof approvalSettingsEn, string> = {
  "approvalSettings.rules.title": "Deine Regeln",
  "approvalSettings.rules.hint":
    "Eine Regel bestätigt passende Schreibzugriffe für dich – im Chat und in gespeicherten Workflows. Bestehende Konnektoren und Workflows erreicht sie, sobald du sie dazunimmst.",
  "approvalSettings.rules.edit": "Regel hinzufügen oder ändern",
  "approvalSettings.rules.adminOnly": "Regeln legen Admins des Arbeitsbereichs an und ändern sie.",
  "approvalSettings.offered.title": "Aus dem Chat",
  "approvalSettings.confirmed.title": "Bestätigte Workflows",
  "approvalSettings.confirmed.hint":
    "Eine bestätigte Version läuft, bis du sie widerrufst. Eine geänderte Version fragt einmal neu.",
  "approvalSettings.confirmed.line": "Version {version} · bestätigt seit {date}",
  "approvalSettings.confirmed.empty": "Noch keine bestätigten Workflows.",
  "approvalSettings.confirmed.loadFailed": "Bestätigte Workflows konnten nicht geladen werden.",
  "approvalSettings.confirmed.revokeItem": "Freigabe für „{name}“ widerrufen",
  "approvalSettings.confirmed.object": "Freigabe für {name}",
  "approvalSettings.confirmed.revoked": "Freigabe für {name} widerrufen",
  "approvalSettings.confirmed.revokeConsequence":
    "Neue Runs schreiben nichts und warten, bis du die Version wieder bestätigst. Frühere Runs bleiben.",
  "approvalSettings.confirmed.revokeFailed":
    "Die Freigabe wurde nicht widerrufen. Nichts hat sich geändert.",
  "approvalSettings.held.title": "Zurückgehaltene Runs",
  "approvalSettings.held.hint":
    "Diese Runs haben nichts geschrieben. Öffne einen Run, um seine Schreibzugriffe zu senden, sobald die Version bestätigt ist.",
  "approvalSettings.held.line": "Zurückgehalten {date}",
  "approvalSettings.held.unnamed": "Run ohne Workflow",
  "approvalSettings.held.open": "Run öffnen",
  "approvalSettings.held.empty": "Kein Run wartet auf dich.",
  "approvalSettings.held.loadFailed": "Zurückgehaltene Runs konnten nicht geladen werden.",
  "approvalSettings.places.title": "Wo du die finale Karte öffnen kannst",
  "approvalSettings.places.hint":
    "Im Chat und in der CLI öffnet der Link die finale Karte im Cockpit. Der angemeldete Eigentümer bestätigt dort einmal.",
  "approvalSettings.places.cockpit": "Cockpit",
  "approvalSettings.places.cockpitState": "Die finale Karte hier bestätigen",
  "approvalSettings.places.cli": "CLI",
  "approvalSettings.places.cliState": "Link öffnet die finale Karte im Cockpit",
  "approvalSettings.places.telegram": "Telegram",
  "approvalSettings.places.slack": "Slack",
  "approvalSettings.places.google_chat": "Google Chat",
  "approvalSettings.places.teams": "Microsoft Teams",
  "approvalSettings.places.linked": "Linkbutton verfügbar seit {date}",
  "approvalSettings.places.notLinked": "Für Linkbuttons verbinden",
  "approvalSettings.places.connect": "Verbinden",
  "approvalSettings.places.cockpitOnly":
    "Anmeldungen, Zugangsdaten, Zahlungen und Gerätezugriff gibt es nur im Cockpit.",
};
