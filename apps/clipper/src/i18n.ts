export interface Copy {
  title: string;
  heading: string;
  setup: string;
  category: string;
  newCategory: string;
  categoryName: string;
  save: string;
  retry: string;
  settings: string;
  saved: string;
  duplicate: string;
  replace: string;
  copy: string;
  content: string;
  titleField: string;
  sourceField: string;
  error: string;
  connection: string;
  engine: string;
  key: string;
  saveConnection: string;
  browserLogin: string;
  advanced: string;
  signInFailed: string;
  signingIn: string;
  revocationFailed: string;
  manualHelp: string;
  clearKey: string;
  author: string;
  publishedAt: string;
  discard: string;
  newCapture: string;
  captureFailed: string;
  draftOtherEngine: string;
  needsSettings: string;
  categoryRequired: string;
  needsClipApi: string;
  intakeUnavailable: string;
  invalidApiKey: string;
  missingIntakeReadPermission: string;
  missingIntakeWritePermission: string;
  connectionFailed: string;
  apiResponseFailed: string;
  collectionRejected: string;
  connectionRetrySucceeded: string;
  checkingConnection: string;
  connectionVerified: string;
  connectionReadOnlyVerified: string;
  categoryUnavailable: string;
  categoriesUnavailable: string;
  categoriesLoading: string;
  destinationUnavailable: string;
  checkConnection: string;
  emptyPreview: string;
  attemptUncertain: string;
  permissionDenied: string;
  invalidEngine: string;
  keyRequired: string;
  savedConnection: string;
  keyCleared: string;
  retryAttempt: string;
  previousSaved: string;
  capturedFrom: string;
  drafts: string;
  currentPage: string;
  otherDraft: string;
  contentPreview: string;
  contentSize: string;
  description: string;
  transcript: string;
  transcriptUnavailable: string;
  contentChanged: string;
  mainContentUnavailable: string;
  metadataUnavailable: string;
  articleFallback: string;
  selectionEmpty: string;
  words: string;
  characters: string;
  reopenCapture: string;
  note: string;
  details: string;
  review: string;
  reviewPrompt: string;
  reviewItemPrompt: string;
  journey: string;
  notKnowledge: string;
  savedForReview: string;
  retryPending: string;
  help: string;
  helpLabel: string;
  intro: string;
  languageField: string;
  settingsTitle: string;
  updateAvailable: string;
  updateDownload: string;
}

export const copy: Record<"de" | "en", Copy> = {
  de: {
    title: "In SubKit sammeln",
    note: "Warum ist das interessant? (optional)",
    details: "Details und Inhalt bearbeiten",
    review: "Im Chat prüfen",
    reviewPrompt:
      "Schau meine neuen {collection}-Einträge durch. Welche davon helfen uns? Schlage mit Quellenbezug vor, was wir übernehmen sollten, als Wissen oder als Skill.",
    reviewItemPrompt:
      "Prüfe diesen gesammelten Eintrag. Bewerte seinen Nutzen und bereite einen Vorschlag mit Quelle und Ziel zur Bestätigung vor, als Wissen oder als Skill.",
    journey: "Sammeln → im Chat prüfen → Übernahme bestätigen → Wissen oder Skill",
    notKnowledge: "Noch nicht als Wissen oder Skill übernommen.",
    savedForReview: "Gesammelt für die Prüfung",
    retryPending:
      "Die Speicherung ist noch nicht bestätigt. Versuche es erneut; dein Entwurf bleibt erhalten.",
    heading: "Für später sammeln",
    setup: "Verbindung einrichten",
    category: "Kategorie",
    newCategory: "Neue Kategorie",
    categoryName: "Neue Kategorie",
    save: "Sammeln",
    retry: "Erneut versuchen",
    settings: "Einstellungen",
    saved: "Gesammelt",
    duplicate: "Dieser Clip existiert bereits.",
    replace: "Ersetzen",
    copy: "Als Kopie sichern",
    content: "Markdown",
    titleField: "Titel",
    sourceField: "Quelladresse",
    error: "Der Entwurf bleibt lokal erhalten.",
    connection: "Verbindung",
    engine: "Engine-Adresse",
    key: "API-Schlüssel",
    browserLogin: "Im Browser anmelden",
    advanced: "Erweiterte Einstellungen",
    signInFailed:
      "Anmeldung nicht abgeschlossen. Prüfe die Engine-Adresse und versuche es erneut. Bei einer älteren Engine kannst du unter „Erweiterte Einstellungen“ einen API-Schlüssel verwenden.",
    signingIn: "Bestätige den Zugriff im Anmeldefenster.",
    revocationFailed:
      "Die Anmeldung wurde lokal entfernt. Der Server konnte den Zugang nicht widerrufen.",
    manualHelp:
      "Erstelle im Cockpit unter „API-Zugang“ einen Schlüssel mit der Vorlage „Web Clipper“.",
    saveConnection: "Verbindung speichern",
    clearKey: "Abmelden",
    author: "Autor der Quelle",
    publishedAt: "Veröffentlicht am",
    discard: "Entwurf verwerfen",
    newCapture: "Neu erfassen",
    captureFailed: "Die Seite konnte nicht erfasst werden.",
    draftOtherEngine: "Dieser Entwurf gehört zu einer anderen Engine.",
    needsSettings: "Melde dich in den Verbindungseinstellungen an, um Seiten zu sammeln.",
    categoryRequired: "Gib eine gültige Kategorie ein.",
    needsClipApi: "Sammeln ist hier noch nicht verfügbar.",
    intakeUnavailable: "Sammeln ist gerade nicht verfügbar. Dein Entwurf bleibt gespeichert.",
    invalidApiKey:
      "Die Anmeldung ist ungültig oder abgelaufen. Melde dich in den Verbindungseinstellungen erneut an.",
    missingIntakeReadPermission:
      "Dein Zugang darf keine Kategorien lesen. Bitte um die Berechtigung intake:read.",
    missingIntakeWritePermission:
      "Dein Zugang darf keine Clips sammeln. Bitte um die Berechtigung intake:write. Dein Entwurf bleibt erhalten.",
    connectionFailed:
      "Die SubKit-API ist nicht erreichbar. Prüfe Engine-Adresse, Internetverbindung und den Chrome-Zugriff auf diese Adresse.",
    apiResponseFailed: "Die SubKit-API hat die Anfrage abgelehnt.",
    collectionRejected:
      "SubKit hat den Clip abgelehnt. Dein Entwurf bleibt gespeichert. Prüfe Kategorie und Inhalt und versuche es erneut.",
    connectionRetrySucceeded: "Verbindung aktiv. Kategorien wurden aktualisiert.",
    checkingConnection: "Einstellungen gespeichert. Verbindung wird geprüft …",
    connectionVerified: "Verbindung geprüft. Kategorien geladen und Sammelrecht bestätigt.",
    connectionReadOnlyVerified:
      "Verbindung steht. Die Engine kann noch nicht prüfen, ob dein Schlüssel Clips speichern darf. Beim Sammeln wird das geprüft.",
    categoryUnavailable:
      "Die gespeicherte Kategorie ist nicht verfügbar. Wähle eine andere Kategorie.",
    categoriesUnavailable: "Kategorien gerade nicht verfügbar",
    categoriesLoading: "Kategorien werden geladen.",
    destinationUnavailable: "Wähle eine gültige Kategorie, bevor du sammelst.",
    checkConnection: "Verbindung prüfen",
    emptyPreview: "Markiere den gewünschten Text auf der Seite und erfasse ihn erneut.",
    attemptUncertain:
      "Der vorige Speicherversuch ist unklar. Prüfe den Entwurf und starte einen neuen Versuch.",
    permissionDenied: "Erlaube den Zugriff auf diese Engine, um die Verbindung zu speichern.",
    invalidEngine: "Nutze HTTPS oder HTTP auf localhost.",
    keyRequired: "Gib einen API-Schlüssel für die neue Engine ein.",
    savedConnection: "Einstellungen gespeichert. Verbindung noch nicht geprüft.",
    keyCleared: "Du bist abgemeldet.",
    retryAttempt: "Neuen Speicherversuch starten",
    previousSaved: "Der vorige Inhalt wurde gespeichert. Deine Änderungen sind noch ein Entwurf.",
    capturedFrom: "Erfasst von",
    drafts: "Entwürfe",
    currentPage: "Aktuelle Seite",
    otherDraft: "Anderer Entwurf",
    contentPreview: "Vorschau",
    contentSize: "Umfang",
    description: "Beschreibung",
    transcript: "Transkript",
    transcriptUnavailable: "Kein Transkript verfügbar.",
    contentChanged:
      "Der Markdown-Text wurde bearbeitet. Passe die Abschnitte erst nach dem Neu-Erfassen an.",
    mainContentUnavailable:
      "Der Hauptinhalt konnte nicht zuverlässig erfasst werden. Markiere den relevanten Text auf der Seite und wähle dann Neu erfassen.",
    metadataUnavailable:
      "Einige Seiteninformationen konnten nicht gelesen werden. Prüfe Titel und Quelle.",
    articleFallback:
      "Der Inhalt wurde vereinfacht als Text erfasst. Prüfe die Vorschau auf Vollständigkeit.",
    selectionEmpty:
      "Es wurde kein Text erfasst. Klicke auf „Neu erfassen“, um die Seite zu sammeln. Für einen Ausschnitt markiere vorher den gewünschten Text.",
    words: "Wörter",
    characters: "Zeichen",
    reopenCapture: "Öffne den Clipper über die Symbolleiste auf dieser Seite erneut.",
    help: "Hilfe",
    helpLabel: "Hilfe zum Web Clipper öffnen",
    intro:
      "Melde dich bei deiner SubKit-Instanz an, um Inhalte in deinem Arbeitsbereich zu sammeln.",
    languageField: "Sprache",
    settingsTitle: "SubKit Clipper – Einstellungen",
    updateAvailable:
      "Update verfügbar: Version {version}. Entpacke sie in den Ordner der Erweiterung und lade die Erweiterung neu.",
    updateDownload: "Herunterladen",
  },
  en: {
    title: "Collect in SubKit",
    note: "Why is this interesting? (optional)",
    details: "Details and edit content",
    review: "Review in chat",
    reviewPrompt:
      "Review my new {collection} entries. Which ones help us? Propose what we should retain, as knowledge or as a skill, with its sources.",
    reviewItemPrompt:
      "Review this collected item. Assess its usefulness and prepare a proposal with its source and destination, as knowledge or as a skill, for confirmation.",
    journey: "Collect → review in chat → confirm admission → knowledge or skill",
    notKnowledge: "Not yet admitted as knowledge or a skill.",
    savedForReview: "Collected for review",
    retryPending: "Saving is not confirmed yet. Retry; your draft remains available.",
    heading: "Collect for later",
    setup: "Set up connection",
    category: "Category",
    newCategory: "New category",
    categoryName: "New category",
    save: "Collect",
    retry: "Try again",
    settings: "Settings",
    saved: "Collected",
    duplicate: "This clip already exists.",
    replace: "Replace",
    copy: "Save a copy",
    content: "Markdown",
    titleField: "Title",
    sourceField: "Source address",
    error: "The draft remains on this device.",
    connection: "Connection",
    engine: "Engine address",
    key: "API key",
    browserLogin: "Sign in with browser",
    advanced: "Advanced settings",
    signInFailed:
      "Sign-in did not finish. Check the engine address and try again. For an older engine, enter an API key under “Advanced settings”.",
    signingIn: "Confirm access in the sign-in window.",
    revocationFailed: "Signed out locally. The server could not revoke access.",
    manualHelp: "In the Cockpit, open “API access” and create a key with the “Web Clipper” preset.",
    saveConnection: "Save connection",
    clearKey: "Sign out",
    author: "Source author",
    publishedAt: "Published at",
    discard: "Discard draft",
    newCapture: "Capture again",
    captureFailed: "The page could not be captured.",
    draftOtherEngine: "This draft belongs to a different engine.",
    needsSettings: "Sign in through the connection settings to collect pages.",
    categoryRequired: "Enter a valid category.",
    needsClipApi: "Collecting is not available here.",
    intakeUnavailable: "Collecting is currently unavailable. Your draft remains saved.",
    invalidApiKey:
      "Your sign-in is invalid or has expired. Sign in again through the connection settings.",
    missingIntakeReadPermission:
      "Your account cannot read categories. Ask for the intake:read permission.",
    missingIntakeWritePermission:
      "Your account cannot collect clips. Ask for the intake:write permission. Your draft is still saved.",
    connectionFailed:
      "The SubKit API could not be reached. Check the engine address, internet connection, and Chrome access to this address.",
    apiResponseFailed: "The SubKit API rejected the request.",
    collectionRejected:
      "SubKit rejected the clip. Your draft remains saved. Check its category and content, then retry.",
    connectionRetrySucceeded: "Connection is active. Categories were refreshed.",
    checkingConnection: "Settings saved. Checking connection …",
    connectionVerified:
      "Connection checked. Categories loaded and collection permission confirmed.",
    connectionReadOnlyVerified:
      "Connection is active. This engine cannot check whether your key may save clips yet. That is checked when you collect.",
    categoryUnavailable: "The saved category is unavailable. Choose another category.",
    categoriesUnavailable: "Categories currently unavailable",
    categoriesLoading: "Loading categories.",
    destinationUnavailable: "Choose a valid category before collecting.",
    checkConnection: "Check connection",
    emptyPreview: "Select the text you want on the page and capture it again.",
    attemptUncertain:
      "The previous save may be incomplete. Review the draft and start a new save attempt.",
    permissionDenied: "Allow access to this engine to save the connection.",
    invalidEngine: "Use an HTTPS address or HTTP on localhost.",
    keyRequired: "Enter an API key for the new engine.",
    savedConnection: "Settings saved. Connection has not been checked yet.",
    keyCleared: "You are signed out.",
    retryAttempt: "Start a new save attempt",
    previousSaved: "The previous content was saved. Your changes remain a draft.",
    capturedFrom: "Captured from",
    drafts: "Drafts",
    currentPage: "Current page",
    otherDraft: "Another draft",
    contentPreview: "Preview",
    contentSize: "Size",
    description: "Description",
    transcript: "Transcript",
    transcriptUnavailable: "No transcript is available.",
    contentChanged: "The Markdown was edited. Capture again before changing included sections.",
    mainContentUnavailable:
      "The main content could not be captured reliably. Select the relevant text on the page, then choose Capture again.",
    metadataUnavailable: "Some page information could not be read. Check the title and source.",
    articleFallback:
      "The content was captured as simplified text. Check the preview for completeness.",
    selectionEmpty:
      "No text was captured. Click ‘Capture again’ to collect the page. For an excerpt, select the text on the page first.",
    words: "words",
    characters: "characters",
    reopenCapture: "Open the clipper from the toolbar on this page again.",
    help: "Help",
    helpLabel: "Open Web Clipper help",
    intro: "Sign in to your SubKit instance to collect content in your workspace.",
    languageField: "Language",
    settingsTitle: "SubKit Clipper settings",
    updateAvailable:
      "Update available: version {version}. Unpack it into the extension folder and reload the extension.",
    updateDownload: "Download",
  },
} as const;

export type Language = keyof typeof copy;

export interface WorkerCopy {
  page: string;
  selection: string;
  engineRequired: string;
  captureFailed: string;
  noActiveTab: string;
  draftMissing: string;
  draftIdentityChanged: string;
  draftInvalid: string;
  pageChanged: string;
  engineChanged: string;
}

export const workerCopy: Record<Language, WorkerCopy> = {
  de: {
    page: "Seite in SubKit sichern",
    selection: "Auswahl in SubKit sichern",
    engineRequired: "Lege vor dem Erfassen eine Engine-Adresse fest.",
    captureFailed: "Die Seite konnte nicht erfasst werden.",
    noActiveTab: "Es ist kein aktiver Tab verfügbar.",
    draftMissing: "Der Entwurf ist nicht mehr verfügbar.",
    draftIdentityChanged: "Der Entwurf gehört nicht mehr zu dieser Seite oder Engine.",
    draftInvalid: "Der Entwurf ist ungültig.",
    pageChanged: "Die Seite hat sich während der Erfassung geändert. Erfasse sie erneut.",
    engineChanged:
      "Die Engine-Adresse hat sich während der Erfassung geändert. Erfasse die Seite erneut.",
  },
  en: {
    page: "Save page to SubKit",
    selection: "Save selection to SubKit",
    engineRequired: "Set an engine address before capturing.",
    captureFailed: "The page could not be captured.",
    noActiveTab: "No active tab is available.",
    draftMissing: "The draft is no longer available.",
    draftIdentityChanged: "The draft identity changed.",
    draftInvalid: "The draft is invalid.",
    pageChanged: "The page changed while it was being captured. Capture it again.",
    engineChanged:
      "The engine address changed while the page was being captured. Capture it again.",
  },
};
