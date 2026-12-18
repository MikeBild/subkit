import type { ApprovalDecisionDenialCode } from "../../tools/index.ts";
import type { AuthLocale } from "../routes/oauth/ui.ts";

const en = {
  pending: "Decision pending",
  title: "Allow this action once?",
  requester: "Requested by",
  decider: "Deciding person",
  person: "Person",
  systemAccount: "System account",
  ownRequest: "Your request",
  titleForTarget: "Allow {operation} to {target} once?",
  titleForRead: "Allow reading from {target} once?",
  titleForWrite: "Allow writing to {target} once?",
  titleForDelete: "Allow deleting in {target} once?",
  titleForRequests: "Allow {count} prepared requests once?",
  intro: "Allows exactly this one action. Anything else needs a new decision.",
  targetShort: "Target",
  titleForRename: "Allow renaming {workflow} once?",
  titleForWorkflowChange: "Allow changing {workflow} once?",
  proposedName: "New name",
  proposedSlug: "New slug",
  proposedDescription: "New description",
  proposedLifecycle: "New status",
  cleared: "Cleared",
  unknownEffect: "What this action reaches is not shown in advance.",
  titleForTool: "Allow {tool} once?",
  titleForToolTarget: "Allow {tool} on {target} once?",
  action: "Action",
  inputs: "Inputs",
  inputsOmitted: "Not shown: {count} more inputs, such as paths, message text or credentials.",
  workspaceWide: "Whole workspace (not tied to dev or prod)",
  connectorTarget: "Connector",
  reasonClassFixed: "“{kind}” always asks. No setting turns this off.",
  reasonClassAsk:
    "Your workspace asks before “{kind}”. An administrator can set this kind to “Allow” in the approval settings.",
  reasonWriteGate: "This action changes data and asks before it runs.",
  approvalClasses: {
    subkit_changes: "Changes in SubKit",
    sign_in: "Signing in to services",
    connector_changes: "Changes to connectors",
    settings_rights: "Settings, rights and proposals",
    runs: "Rerunning and stopping runs",
    delete_revoke: "Deleting and revoking",
    credentials: "Entering credentials",
    device_sensitive: "Payments, sending and new accounts on a device",
  },
  reasonExternalDefault:
    "No “Allow without asking” rule covers this request. Rules only apply to connectors created after the rules were saved, or to existing connectors you applied them to.",
  reasonAskFirst:
    "“Ask before writing” is on for you. It applies to every write, even when the workspace allows requests without asking.",
  egressTitle: "Review external data access",
  egressIntro: "Allow this call once, or save a rule for this connector and action.",
  durableSaved:
    "The call is approved and an Egress Allow rule is saved in Settings → Rules. It lasts until revoked, without expiry or a daily limit. Other approval rules still apply.",
  reasonEgress:
    "Egress asks before full connector data leaves SubKit for an external client. Allow once, or let an administrator allow this connector and action until the rule is revoked.",
  reasonWorkspaceRule: "One of your rules asks before this request.",
  reasonInput:
    "The inputs need a decision, for example a write, a connector’s full response or passing run data on.",
  reasonCredential: "The inputs contain credentials. This always asks.",
  reasonOverride: "This conversation is set to ask before this tool runs.",
  reasonHeldWrites:
    "The prepared run held back its writes. They are only sent after your decision.",
  openWorkspaceApprovals: "Open request approvals",
  openAskFirst: "Open “Ask before writing”",
  openClassSetting: "Open approval settings",
  contextNote:
    "This tool call is waiting for a human decision. Preparation may already have run; allowing it is not evidence of execution or success.",
  summary: "Binding",
  tool: "Tool",
  workflow: "Workflow",
  environment: "Environment",
  unspecified: "Not recorded",
  dev: "Development (dev)",
  prod: "Production (prod)",
  scope: "Allowed scope",
  once: "One use of this tool call — no standing approval",
  expiry: "Decide by",
  claim: "After allowing",
  claimHelp:
    "The system has at least {minutes} minutes, or until the request expires if that is later, to use this one-time permission. This does not prove that execution starts or succeeds within that time.",
  why: "Why a decision is needed",
  whyHelp:
    "This call requested a separate human decision. It cannot allow itself or extend an existing approval.",
  changes: "Change since the previous approval",
  changesHelp:
    "No comparison with a previous approval is recorded. Do not assume that this is the first request or that its boundary is unchanged.",
  effects: "Prepared external requests",
  effectsHelp:
    "These requests were resolved during preparation and held, not sent. Credentials and full inputs are not displayed.",
  missing:
    "No external-request preview is recorded for this tool call. That does not establish that the operation is read-only or has no external effect.",
  limitations:
    "The saved preview does not establish immutable workflow-version or connector-permission binding. Review the requested action before deciding.",
  version: "Prepared version ID",
  versionOnlyHelp:
    "The prepared version, inputs and environment are recorded. A verified review of the final requests is missing; version binding alone does not establish an external-effect boundary.",
  boundHelp:
    "These prepared HTTP requests are bound to the workflow version, inputs, environment and identified connector access, including credential references in earlier steps. Changed requests or access require a new decision. This is not a standing workflow approval.",
  directBoundHelp:
    "This single-use connector action is bound to its saved configuration, environment and credential permissions. Changes require a new decision; this is not permission for later calls or other targets.",
  directEffectsHelp:
    "This action is planned against the saved connector below. Requesting approval has not sent it. Credentials are hidden.",
  attempts: "Allowed dispatch attempts",
  attemptsValue: "At most {count} for this prepared request",
  attemptsHelp:
    "A run can contain several requests. Each limit includes retries; a reserved attempt may already have reached the external system. No exactly-once effect or automatic rollback is guaranteed.",
  requestContent: "Prepared request content",
  contentHelp:
    "Sensitive fields and header values are hidden. Content is shown as text, never executed.",
  contentTruncated: "Content is truncated. This is not a complete content review.",
  opaqueContent: "An opaque payload is not displayed. Its content cannot be reviewed here.",
  missingReview: "No verified content review is available for this prepared request.",
  step: "Step",
  method: "Operation",
  target: "Target (sensitive URL parts hidden)",
  details: "Details",
  via: "Requested via",
  signed: "Signed in as",
  attribution: "Your decision is recorded against this account.",
  approve: "Allow once",
  approveAlways: "Always allow this connector and action",
  decline: "Decline",
  language: "Language",
  outcome: "Decision and execution are separate",
  outcomeHelp:
    "Check the execution history for the actual result. A permission, queue entry or used handle is not a successful external action.",
  result: {
    allowedTitle: "Allowed",
    declinedTitle: "Declined",
    expiredTitle: "Expired",
    answeredTitle: "Already answered",
    linkTitle: "Link not valid",
    signTitle: "Sign in to decide",
    checkTitle: "Not sent",
    refusedTitle: "Not possible",
    allowed: "{what}, once.",
    declined: "{what}, not allowed.",
    expired: "This link no longer works.",
    answeredGranted: "This request is already allowed.",
    answeredDeclined: "This request was already declined.",
    answeredUsed: "This permission was already used.",
    link: "Open the complete link again.",
    sign: "Open the link again and sign in.",
    check: "Open the link again and decide there.",
    continues: "The assistant continues now.",
    close: "You can close this window.",
    newLink: "Ask the assistant for a new link.",
    nothingDecided: "Nothing was decided.",
    nothingChanged: "Nothing was changed.",
    toChat: "Back to chat",
    viewRun: "View run",
    whatTarget: "{operation} to {target}",
    whatRead: "Read from {target}",
    whatWrite: "Write to {target}",
    whatDelete: "Delete in {target}",
    whatRequests: "{count} prepared requests",
    whatRename: "Rename {workflow}",
    whatChange: "Change {workflow}",
    whatTool: "Run {tool}",
    whatToolTarget: "{tool} on {target}",
  },
};

const de: typeof en = {
  pending: "Entscheidung ausstehend",
  title: "Diese Aktion einmal erlauben?",
  requester: "Angefragt von",
  decider: "Entscheidet",
  person: "Person",
  systemAccount: "Systemkonto",
  ownRequest: "Eigene Anfrage",
  titleForTarget: "{operation} an {target} einmal erlauben?",
  titleForRead: "Lesen aus {target} einmal erlauben?",
  titleForWrite: "Schreiben in {target} einmal erlauben?",
  titleForDelete: "Löschen in {target} einmal erlauben?",
  titleForRequests: "{count} vorbereitete Zugriffe einmal erlauben?",
  intro: "Erlaubt genau diese eine Aktion. Alles Weitere braucht eine neue Entscheidung.",
  targetShort: "Ziel",
  titleForRename: "Umbenennen von {workflow} einmal erlauben?",
  titleForWorkflowChange: "Änderung an {workflow} einmal erlauben?",
  proposedName: "Neuer Name",
  proposedSlug: "Neuer Slug",
  proposedDescription: "Neue Beschreibung",
  proposedLifecycle: "Neuer Status",
  cleared: "Geleert",
  unknownEffect: "Was diese Aktion erreicht, ist vorab nicht sichtbar.",
  titleForTool: "„{tool}“ einmal erlauben?",
  titleForToolTarget: "„{tool}“ für {target} einmal erlauben?",
  action: "Aktion",
  inputs: "Eingaben",
  inputsOmitted:
    "Nicht angezeigt: {count} weitere Eingaben, etwa Pfade, Nachrichtentext oder Zugangsdaten.",
  workspaceWide: "Ganzer Arbeitsbereich (nicht an dev oder prod gebunden)",
  connectorTarget: "Connector",
  reasonClassFixed: "„{kind}“ fragt immer. Keine Einstellung schaltet das ab.",
  reasonClassAsk:
    "Dein Arbeitsbereich fragt bei „{kind}“ vorher nach. Admins können diese Art in den Freigabe-Einstellungen auf „Erlauben“ stellen.",
  reasonWriteGate: "Diese Aktion ändert Daten und fragt vorher nach.",
  approvalClasses: {
    subkit_changes: "Änderungen in SubKit",
    sign_in: "Anmelden bei Diensten",
    connector_changes: "Änderungen an Konnektoren",
    settings_rights: "Einstellungen, Rechte und Vorschläge",
    runs: "Runs erneut starten und abbrechen",
    delete_revoke: "Löschen und Widerrufen",
    credentials: "Zugangsdaten eingeben",
    device_sensitive: "Zahlungen, Senden und neue Konten auf einem Gerät",
  },
  reasonExternalDefault:
    "Für diese Anfrage gilt keine Regel „Ohne Rückfrage“. Regeln gelten nur für Connectors, die nach dem Speichern der Regeln angelegt wurden, oder für bestehende Connectors, auf die du sie angewendet hast.",
  reasonAskFirst:
    "Bei dir ist „Vor dem Schreiben fragen“ eingeschaltet. Das gilt für jeden Schreibzugriff, auch wenn der Arbeitsbereich Anfragen ohne Rückfrage erlaubt.",
  egressTitle: "Externen Datenzugriff prüfen",
  egressIntro:
    "Diesen Aufruf einmal erlauben oder eine Regel für diesen Connector und diese Aktion speichern.",
  durableSaved:
    "Der Aufruf ist erlaubt und eine Egress-Regel ist unter Einstellungen → Regeln gespeichert. Sie gilt bis zum Widerruf, ohne Ablaufdatum oder Tageslimit. Andere Freigaberegeln gelten weiterhin.",
  reasonEgress:
    "Egress fragt, bevor vollständige Connector-Daten SubKit an einen externen Client verlassen. Einmal erlauben oder als Administrator diesen Connector und diese Aktion bis zum Widerruf erlauben.",
  reasonWorkspaceRule: "Eine deiner Regeln verlangt für diese Anfrage eine Rückfrage.",
  reasonInput:
    "Die Eingaben verlangen eine Entscheidung, etwa ein Schreibzugriff, die vollständige Antwort eines Connectors oder die Weitergabe von Run-Daten.",
  reasonCredential: "Die Eingaben enthalten Zugangsdaten. Das fragt immer.",
  reasonOverride: "In dieser Unterhaltung ist festgelegt, dass dieses Tool vorher fragt.",
  reasonHeldWrites:
    "Der vorbereitete Run hat seine Schreibzugriffe zurückgehalten. Sie werden erst nach deiner Entscheidung gesendet.",
  openWorkspaceApprovals: "Freigaben für Anfragen öffnen",
  openAskFirst: "„Vor dem Schreiben fragen“ öffnen",
  openClassSetting: "Freigabe-Einstellungen öffnen",
  contextNote:
    "Dieser Werkzeug-Aufruf wartet auf eine menschliche Entscheidung. Vorbereitende Schritte können bereits gelaufen sein; die Erlaubnis bestätigt weder den Run noch seinen Erfolg.",
  summary: "Bindung",
  tool: "Tool",
  workflow: "Workflow",
  environment: "Umgebung",
  unspecified: "Nicht hinterlegt",
  dev: "Test (dev)",
  prod: "Produktion (prod)",
  scope: "Erlaubter Umfang",
  once: "Einmalige Verwendung dieses Tool-Aufrufs — keine dauerhafte Freigabe",
  expiry: "Entscheiden bis",
  claim: "Nach dem Erlauben",
  claimHelp:
    "Das System hat mindestens {minutes} Minuten oder bis die Anfrage abläuft, je nachdem, was später ist, um diese einmalige Erlaubnis zu nutzen. Das bestätigt weder den Start noch den Erfolg innerhalb dieses Zeitfensters.",
  why: "Warum eine Entscheidung nötig ist",
  whyHelp:
    "Dieser Aufruf hat eine eigene menschliche Entscheidung angefordert. Er kann sich weder selbst erlauben noch eine bestehende Freigabe erweitern.",
  changes: "Änderung seit der letzten Entscheidung",
  changesHelp:
    "Ein Vergleich mit einer früheren Entscheidung ist nicht hinterlegt. Daraus folgt weder, dass dies die erste Anfrage ist, noch dass die Grenze unverändert ist.",
  effects: "Vorbereitete externe Anfragen",
  effectsHelp:
    "Diese Anfragen wurden bei der Vorbereitung ermittelt und zurückgehalten, nicht gesendet. Zugangsdaten und vollständige Eingaben werden nicht angezeigt.",
  missing:
    "Für diesen Tool-Aufruf ist keine Vorschau externer Anfragen hinterlegt. Das bedeutet nicht, dass die Operation nur liest oder keine externe Wirkung hat.",
  limitations:
    "Die gespeicherte Vorschau belegt keine unveränderliche Bindung an Workflow-Version oder Konnektor-Rechte. Prüfe die angeforderte Aktion vor der Entscheidung.",
  version: "ID der vorbereiteten Version",
  versionOnlyHelp:
    "Vorbereitete Version, Eingaben und Umgebung sind hinterlegt. Eine verifizierte Ansicht der fertigen Anfragen fehlt; die Versionsbindung allein legt noch keine Grenze für externe Wirkungen fest.",
  boundHelp:
    "Diese vorbereiteten HTTP-Anfragen sind an Workflow-Version, Eingaben, Umgebung und ermittelte Connector-Zugriffe gebunden, einschließlich der Zugangsdaten aus früheren Schritten. Geänderte Anfragen oder Zugriffsrechte benötigen eine neue Entscheidung. Dies ist keine dauerhafte Workflow-Freigabe.",
  directBoundHelp:
    "Diese einmalige Connector-Aktion ist an die gespeicherte Konfiguration, Umgebung und Zugriffsrechte der Zugangsdaten gebunden. Änderungen benötigen eine neue Entscheidung. Die Erlaubnis gilt nicht für spätere Aufrufe oder andere Ziele.",
  directEffectsHelp:
    "Diese Aktion ist für den unten genannten gespeicherten Connector vorgesehen. Die Anfrage hat sie noch nicht ausgeführt. Zugangsdaten sind verborgen.",
  attempts: "Erlaubte Sendeversuche",
  attemptsValue: "Höchstens {count} für diese vorbereitete Anfrage",
  attemptsHelp:
    "Ein Run kann mehrere Anfragen enthalten. Das jeweilige Limit schließt Wiederholungen ein; ein reservierter Versuch kann das Fremdsystem bereits erreicht haben. Genau eine externe Wirkung oder automatisches Rückgängigmachen wird nicht zugesagt.",
  requestContent: "Vorbereiteter Anfrageinhalt",
  contentHelp:
    "Sensible Felder und Header-Werte sind verborgen. Inhalte werden nur als Text angezeigt, nie ausgeführt.",
  contentTruncated: "Der Inhalt ist gekürzt. Dies ist keine vollständige Inhaltsprüfung.",
  opaqueContent:
    "Ein nicht strukturiertes Payload wird nicht angezeigt. Sein Inhalt kann hier nicht geprüft werden.",
  missingReview: "Für diese vorbereitete Anfrage liegt keine verifizierte Inhaltsansicht vor.",
  step: "Schritt",
  method: "Operation",
  target: "Ziel (sensible URL-Bestandteile verborgen)",
  details: "Details",
  via: "Angefordert über",
  signed: "Angemeldet als",
  attribution: "Deine Entscheidung wird diesem Konto zugeordnet.",
  approve: "Einmal erlauben",
  approveAlways: "Diesen Connector und diese Aktion immer erlauben",
  decline: "Ablehnen",
  language: "Sprache",
  outcome: "Entscheidung und Run sind getrennt",
  outcomeHelp:
    "Das tatsächliche Ergebnis steht im Run-Verlauf. Eine Erlaubnis, ein Warteschlangeneintrag oder eine genutzte Erlaubnis ist keine erfolgreiche externe Aktion.",
  result: {
    allowedTitle: "Erlaubt",
    declinedTitle: "Abgelehnt",
    expiredTitle: "Abgelaufen",
    answeredTitle: "Schon beantwortet",
    linkTitle: "Link ungültig",
    signTitle: "Zum Entscheiden anmelden",
    checkTitle: "Nicht übermittelt",
    refusedTitle: "Nicht möglich",
    allowed: "{what}\u00a0– einmal.",
    declined: "{what}\u00a0– nicht erlaubt.",
    expired: "Dieser Link gilt nicht mehr.",
    answeredGranted: "Diese Anfrage ist schon erlaubt.",
    answeredDeclined: "Diese Anfrage wurde schon abgelehnt.",
    answeredUsed: "Diese Erlaubnis wurde schon genutzt.",
    link: "Öffne den vollständigen Link noch einmal.",
    sign: "Öffne den Link noch einmal und melde dich an.",
    check: "Öffne den Link noch einmal und entscheide dort.",
    continues: "Der Assistent macht jetzt weiter.",
    close: "Du kannst dieses Fenster schließen.",
    newLink: "Bitte den Assistenten um einen neuen Link.",
    nothingDecided: "Es wurde nichts entschieden.",
    nothingChanged: "Es wurde nichts geändert.",
    toChat: "Zum Chat",
    viewRun: "Run ansehen",
    whatTarget: "{operation} an {target}",
    whatRead: "Aus {target} lesen",
    whatWrite: "In {target} schreiben",
    whatDelete: "In {target} löschen",
    whatRequests: "{count} vorbereitete Anfragen",
    whatRename: "{workflow} umbenennen",
    whatChange: "{workflow} ändern",
    whatTool: "{tool} ausführen",
    whatToolTarget: "{tool} für {target}",
  },
};

export function approvalCopy(locale: AuthLocale): typeof en {
  return locale === "de" ? de : en;
}

export function approvalDenialCopy(code: ApprovalDecisionDenialCode, locale: AuthLocale): string {
  const result = approvalCopy(locale).result;
  const messages: Record<ApprovalDecisionDenialCode, string> = {
    approval_rule_refused:
      locale === "de"
        ? "Die dauerhafte Freigabe ist nicht mehr verfügbar. Regeln neu laden und eine neue Freigabe von einem Administrator anfordern."
        : "This durable approval is no longer available. Reload the rules and request a fresh approval from an administrator.",
    approval_not_found: result.expired,
    approval_already_granted: result.answeredGranted,
    approval_already_declined: result.answeredDeclined,
    approval_already_used: result.answeredUsed,
    approval_expired: result.expired,
  };
  return messages[code];
}
