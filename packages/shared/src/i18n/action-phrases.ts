type PhraseLocale = "de" | "en";

type Phrase = readonly [de: string, en: string, deNamed?: string, enNamed?: string];

export const ACTION_PHRASES: Readonly<Record<string, Phrase>> = {
  save_task: ["Aufgabe speichern", "Save a task"],
  run_task: ["Aufgabe ausführen", "Run a task"],
  abort_task_run: ["Run einer Aufgabe abbrechen", "Stop a task run"],
  pause_task: ["Aufgabe pausieren", "Pause a task"],
  resume_task: ["Aufgabe fortsetzen", "Resume a task"],
  run_workflow: [
    "Workflow ausführen",
    "Run a workflow",
    "Workflow „{name}“ ausführen",
    "Run the workflow “{name}”",
  ],
  rerun_execution: ["Run erneut starten", "Start a run again"],
  abort_execution: ["Workflow-Run abbrechen", "Stop a workflow run"],
  update_workflow: [
    "Workflow ändern",
    "Change a workflow",
    "Workflow „{name}“ ändern",
    "Change the workflow “{name}”",
  ],
  restore_workflow_version: [
    "Frühere Version eines Workflows wiederherstellen",
    "Restore an earlier version of a workflow",
    "Frühere Version von „{name}“ wiederherstellen",
    "Restore an earlier version of “{name}”",
  ],
  delete_workflow: [
    "Workflow löschen",
    "Delete a workflow",
    "Workflow „{name}“ löschen",
    "Delete the workflow “{name}”",
  ],
  propose_workflow_repair: [
    "Korrektur für einen Workflow vorschlagen",
    "Propose a fix for a workflow",
    "Korrektur für „{name}“ vorschlagen",
    "Propose a fix for “{name}”",
  ],
  create_schedule: [
    "Zeitplan anlegen",
    "Create a schedule",
    "Zeitplan für „{name}“ anlegen",
    "Create a schedule for “{name}”",
  ],
  update_schedule: [
    "Zeitplan ändern",
    "Change a schedule",
    "Zeitplan für „{name}“ ändern",
    "Change the schedule for “{name}”",
  ],
  delete_schedule: [
    "Zeitplan löschen",
    "Delete a schedule",
    "Zeitplan für „{name}“ löschen",
    "Delete the schedule for “{name}”",
  ],
  create_knowledge_source: ["Wissensquelle hinzufügen", "Add a knowledge source"],
  update_knowledge_source: ["Wissensquelle ändern", "Change a knowledge source"],
  analyze_knowledge_source: ["Wissensquelle analysieren", "Analyze a knowledge source"],
  delete_knowledge_source: ["Wissensquelle löschen", "Delete a knowledge source"],
  create_skill_draft: ["Skill entwerfen", "Draft a skill"],
  update_skill: ["Skill ändern", "Change a skill"],
  revise_skill: ["Skill überarbeiten", "Revise a skill"],
  publish_skill: ["Skill veröffentlichen", "Publish a skill"],
  delete_skill: ["Skill löschen", "Delete a skill"],
  load_skill: ["Skill laden", "Load a skill"],
  approve_skill_candidate: ["Vorgeschlagenen Skill freigeben", "Release a proposed skill"],
  reject_skill_candidate: ["Vorgeschlagenen Skill verwerfen", "Discard a proposed skill"],
  approve_patch_candidate: ["Vorgeschlagene Korrektur freigeben", "Release a proposed fix"],
  approve_discovery_artifact: ["Ergebnis einer Erkundung freigeben", "Release a discovery result"],
  resolve_capability_gap: [
    "Fehlende Fähigkeit als erledigt markieren",
    "Mark a missing capability as resolved",
  ],
  import_connector_from_spec: [
    "Konnektor aus einer API-Beschreibung anlegen",
    "Create a connector from an API description",
  ],
  save_connector_draft: ["Konnektor speichern", "Save a connector"],
  update_connector: [
    "Konnektor ändern",
    "Change a connector",
    "Konnektor „{name}“ ändern",
    "Change the connector “{name}”",
  ],
  promote_connector: [
    "Konnektor in den Echtbetrieb übernehmen",
    "Move a connector to production",
    "Konnektor „{name}“ in den Echtbetrieb übernehmen",
    "Move the connector “{name}” to production",
  ],
  delete_connector: [
    "Konnektor löschen",
    "Delete a connector",
    "Konnektor „{name}“ löschen",
    "Delete the connector “{name}”",
  ],
  authenticate_oauth: [
    "Bei einem Dienst anmelden",
    "Sign in to a service",
    "Bei „{name}“ anmelden",
    "Sign in to “{name}”",
  ],
  enroll_service_package_connector: ["Dienst verbinden", "Connect a service"],
  manage_service_package_skill: [
    "Gesprächshilfe eines Dienstes ändern",
    "Change a service’s guide",
  ],
  manage_service_package_workflow: [
    "Workflow eines Dienstes ändern",
    "Change a service’s workflow",
  ],
  call_connector: [
    "Anfrage an einen Dienst senden",
    "Send a request to a service",
    "Anfrage an „{name}“ senden",
    "Send a request to “{name}”",
  ],
  probe_connector: [
    "Verbindung zu einem Dienst prüfen",
    "Check the connection to a service",
    "Verbindung zu „{name}“ prüfen",
    "Check the connection to “{name}”",
  ],
  update_tenant_branding: [
    "Erscheinungsbild des Arbeitsbereichs ändern",
    "Change the workspace branding",
  ],
  reset_tenant_branding: [
    "Erscheinungsbild des Arbeitsbereichs zurücksetzen",
    "Reset the workspace branding",
  ],
  create_intake_proposal: ["Eintrag für den Eingang vorschlagen", "Propose an inbox item"],
  revise_intake_proposal: ["Vorschlag im Eingang überarbeiten", "Revise an inbox proposal"],
  move_intake_item: ["Eintrag im Eingang verschieben", "Move an inbox item"],
  restore_intake_item: ["Eintrag im Eingang wiederherstellen", "Restore an inbox item"],
  set_default_intake_category: [
    "Standardkategorie im Eingang festlegen",
    "Set the default inbox category",
  ],
  discard_intake_items: ["Einträge im Eingang verwerfen", "Discard inbox items"],
  subkit_update_setting: ["Einstellung ändern", "Change a setting"],
  edit_role: ["Rolle ändern", "Change a role"],
  update_subscription: ["Benachrichtigungsregel ändern", "Change a notification rule"],
  delete_subscription: ["Benachrichtigungsregel löschen", "Delete a notification rule"],
  apply_package_import: ["Paket importieren", "Import a package"],
  export_tenant_package: ["Paket exportieren", "Export a package"],
  export_diagnostic_context: ["Diagnosedaten exportieren", "Export diagnostic data"],
  create_api_key: ["API-Key anlegen", "Create an API key"],
  revoke_api_key: ["API-Key widerrufen", "Revoke an API key"],
  revoke_portal_token: ["Portal-Link widerrufen", "Revoke a portal link"],
  save_learning: ["Erkenntnis speichern", "Save a learning"],
  remember_for_me: ["Notiz für dich speichern", "Save a note for you"],
  propose_approval_rule: ["Freigaberegel vorschlagen", "Propose an approval rule"],
  read_file: ["Datei lesen", "Read a file"],
  download_file: ["Datei herunterladen", "Download a file"],
  workspace_approval_change: [
    "Freigaberegeln des Arbeitsbereichs ändern",
    "Change the workspace approval rules",
  ],
  browser_open: ["Seite im Browser öffnen", "Open a page in the browser"],
  browser_snapshot: ["Seite im Browser lesen", "Read a page in the browser"],
  browser_press: ["Im Browser klicken", "Click in the browser"],
  browser_fill: ["Felder im Browser ausfüllen", "Fill in fields in the browser"],
  browser_wait: ["Auf eine Seite im Browser warten", "Wait for a page in the browser"],
  browser_extract: ["Daten aus einer Seite lesen", "Read data from a page"],
  browser_screenshot: [
    "Bild einer Seite im Browser aufnehmen",
    "Take a picture of a page in the browser",
  ],
  browser_sign_in: [
    "Im Browser mit gespeicherten Zugangsdaten anmelden",
    "Sign in in the browser with saved credentials",
  ],
  browser_pay: ["Im Browser bezahlen", "Pay in the browser"],
  browser_handover: ["Browser an dich übergeben", "Hand the browser over to you"],
  computer_handover: ["Gerät an dich übergeben", "Hand the device over to you"],
  computer_apps: ["Apps auf dem Gerät auflisten", "List the apps on the device"],
  computer_snapshot: ["Fenster einer App lesen", "Read an app window"],
  computer_screenshot: ["Bild einer App aufnehmen", "Take a picture of an app"],
  computer_press: ["In einer App klicken", "Click in an app"],
  computer_focus: ["Feld in einer App auswählen", "Select a field in an app"],
  computer_select: ["Eintrag in einer App auswählen", "Choose an item in an app"],
  computer_set_value: ["Wert in einer App setzen", "Set a value in an app"],
  computer_type: ["Text in einer App eingeben", "Enter text in an app"],
  computer_key: ["Taste in einer App drücken", "Press a key in an app"],
  computer_scroll: ["In einer App scrollen", "Scroll in an app"],
  files_list: ["Ordner auf dem Gerät auflisten", "List a folder on the device"],
  files_read: ["Datei auf dem Gerät lesen", "Read a file on the device"],
  files_write: ["Datei auf dem Gerät speichern", "Save a file on the device"],
  files_mkdir: ["Ordner auf dem Gerät anlegen", "Create a folder on the device"],
  files_move: ["Datei auf dem Gerät verschieben", "Move a file on the device"],
  files_trash: [
    "Datei auf dem Gerät in den Papierkorb legen",
    "Move a file on the device to the trash",
  ],
};

const WORKFLOW_TOOL = /^wf_(.+)$/;
const CONNECTED_TOOL = /^mcp_(.+?)__(.+)$/;

const put = (template: string, values: Readonly<Record<string, string>>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const readable = (tool: string): string => tool.replace(/[_-]+/g, " ").trim();

function phraseOf(phrase: Phrase, name: string | null, locale: PhraseLocale): string {
  const [de, en, deNamed, enNamed] = phrase;
  const named = locale === "de" ? deNamed : enNamed;
  return name && named ? put(named, { name }) : locale === "de" ? de : en;
}

export function actionPhrase(tool: string, name: string | null, locale: PhraseLocale): string {
  const workflow = WORKFLOW_TOOL.exec(tool)?.[1];
  if (workflow) return phraseOf(ACTION_PHRASES.run_workflow as Phrase, name ?? workflow, locale);
  const connected = CONNECTED_TOOL.exec(tool);
  if (connected) {
    const values = {
      action: readable(connected[2] ?? ""),
      name: name ?? connected[1] ?? "",
    };
    return put(
      locale === "de" ? "„{action}“ in „{name}“ ausführen" : "Run “{action}” in “{name}”",
      values,
    );
  }
  const phrase = Object.hasOwn(ACTION_PHRASES, tool) ? ACTION_PHRASES[tool] : undefined;
  if (phrase) return phraseOf(phrase, name, locale);
  return put(locale === "de" ? "„{action}“ ausführen" : "Run “{action}”", {
    action: readable(tool),
  });
}
