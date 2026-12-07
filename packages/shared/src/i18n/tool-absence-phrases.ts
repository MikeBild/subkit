export const CAPABILITY_NEGATIONS_DE: ReadonlyArray<RegExp> = [
  /(?<![\p{L}])nicht\s+(?:mehr\s+|direkt\s+)?verfügbar(?![\p{L}])/iu,
  /(?<![\p{L}])nicht\s+(?:mehr\s+)?zur\s+Verfügung(?![\p{L}])/iu,
  /(?<![\p{L}])(?:keinen|kein)\s+Zugriff\s+auf(?![\p{L}])/iu,
  /(?<![\p{L}])(?:keine|kein)\s+(?:Funktion|Werkzeug|Tool|Möglichkeit)(?![\p{L}])/iu,
  /(?<![\p{L}])fehlt\s+(?:mir\s+)?(?:hier\s+|gerade\s+)?(?:die|das|eine|ein)\s+(?:Funktion|Werkzeug|Tool|Möglichkeit)(?![\p{L}])/iu,
];

export const CONNECTOR_NOUN_DE = String.raw`konnektor|verbindung`;
export const CREATE_VERBS_DE = String.raw`anleg|anzuleg|anlage|erstell|einricht|einzuricht`;
export const ACTIVATE_VERBS_DE = String.raw`aktivier|freischalt|in\s+produktion\s+(?:nehm|setz)`;
export const RUN_VERBS_DE = String.raw`ausführ|auszuführ|laufen`;
export const PREVIEW_NOUNS_DE = String.raw`probelauf|testlauf|vorschau`;
export const SAVE_PHRASE_DE = { nouns: String.raw`entwurf`, verbs: String.raw`speicher` } as const;

export const TOOL_ABSENCE_SAMPLES_DE = {
  connectorFunctionMissing:
    "Ich kann hier nicht weitermachen, weil die Funktion zum Anlegen des Connectors in dieser Unterhaltung gerade nicht verfügbar ist.",
  connectorNotProvided: "Das Anlegen von Connectors steht mir hier nicht zur Verfügung.",
  serviceDown: "Der Wetterdienst ist gerade nicht verfügbar; der Connector antwortet mit 503.",
  runUnavailable: "Das Ausführen von Workflows ist in dieser Unterhaltung leider nicht verfügbar.",
  runAfterAll: "Doch: ich kann Workflows hier ausführen.",
  careForWorkflow: "Bitte kümmere dich um den Berlin-Wetter-Workflow.",
} as const;
