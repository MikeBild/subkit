import type { AiModelRole } from "@shared/llm-providers.ts";

const DE: Record<AiModelRole, string> = {
  chat: "Chat",
  authoring: "Entwürfe",
  judge: "Prüfung",
  background: "Hintergrundaufgaben",
  summarize: "Zusammenfassungen",
  embeddings: "Wissenssuche",
  transcription: "Transkription",
  pilot: "Cloud-Pilot",
};
const EN: Record<AiModelRole, string> = {
  chat: "Chat",
  authoring: "Drafts",
  judge: "Review",
  background: "Background work",
  summarize: "Summaries",
  embeddings: "Knowledge search",
  transcription: "Transcription",
  pilot: "Cloud trial",
};

export const aiRoleCopy = {
  de: {
    roles: DE,
    loadError: "Die KI-Rollen konnten nicht geladen werden. Lade die Seite neu.",
    saveError:
      "Die Rollen konnten nicht gespeichert werden. Versuche es erneut. Wenn es dabei bleibt, lade die Seite neu.",
    connectionDeleted:
      "Ein gewählter KI-Zugang wurde inzwischen gelöscht. Entferne ihn aus der Liste und wähle einen anderen.",
    policyRefused:
      "Die KI-Richtlinie lässt einen gewählten KI-Zugang nicht zu. Entferne ihn aus der Liste und wähle einen anderen.",
    loading: "KI-Rollen laden",
    title: "KI-Rollen",
    choose: "Wähle Modelle für die jeweilige Aufgabe.",
    setupFirst: "Richte zuerst einen KI-Zugang ein.",
    task: "Aufgabe",
    noModel: "Kein Modell gewählt.",
    access: "KI-Zugang",
    model: "Modell",
    modelId: "Modell-ID",
    add: "Hinzufügen",
    manualModel: "Gib die Modell-ID ein, wenn der Server keine Liste anbietet.",
    modelUnfit: "Dieses Modell kann diese Aufgabe nicht übernehmen.",
    capability: {
      chat: "Sprachmodell",
      embeddings: "Embeddings",
      transcription: "Sprache zu Text",
    },
    capabilityLine: (kind: string) => `Braucht: ${kind}`,
    capabilityMissing: (role: string, kind: string) =>
      `„${role}“ braucht ein Modell vom Typ ${kind}. Wähle ein passendes Modell.`,
    save: "Speichern",
    unavailable: "Verbindung nicht verfügbar",
    up: "Nach oben",
    down: "Nach unten",
    remove: "Entfernen",
    pilotHint:
      "Bezahlt die ersten drei Nachrichten neuer Workspaces ohne eigenen KI-Zugang. Erlaubt ist ein Modell mit höchstens 2 € je Million Eingabe- und 10 € je Million Ausgabetokens.",
    pilotStatus: {
      ready: "Aktiv: Neue Workspaces nutzen dieses Modell.",
      not_assigned: "Aus: Wähle einen KI-Zugang und ein Modell.",
      missing_key: "Aus: Hinterlege für diesen KI-Zugang einen Schlüssel.",
      policy_refused: "Aus: Die KI-Richtlinie lässt diesen Zugang nicht zu.",
      missing_price:
        "Aus: Für dieses Modell ist kein Preis bekannt. Trage ihn in den KI-Einstellungen unter „Modellpreise“ ein.",
      price_above_limit:
        "Aus: Das Modell kostet mehr als 2 € bzw. 10 € je Million Tokens. Wähle ein günstigeres Modell.",
    },
  },
  en: {
    roles: EN,
    loadError: "AI roles could not be loaded. Reload the page.",
    saveError: "The roles could not be saved. Try again. If it keeps failing, reload the page.",
    connectionDeleted:
      "A chosen AI access has been deleted in the meantime. Remove it from the list and choose another one.",
    policyRefused:
      "The AI policy does not allow a chosen AI access. Remove it from the list and choose another one.",
    loading: "Loading AI roles",
    title: "AI roles",
    choose: "Choose models for each task.",
    setupFirst: "Set up AI access first.",
    task: "Task",
    noModel: "No model selected.",
    access: "AI access",
    model: "Model",
    modelId: "Model ID",
    add: "Add",
    manualModel: "Enter the model ID when the server does not provide a list.",
    modelUnfit: "This model cannot serve this task.",
    capability: {
      chat: "Language model",
      embeddings: "Embeddings",
      transcription: "Speech to text",
    },
    capabilityLine: (kind: string) => `Needs: ${kind}`,
    capabilityMissing: (role: string, kind: string) =>
      `“${role}” needs a model of type ${kind}. Pick a model that fits.`,
    save: "Save",
    unavailable: "Connection unavailable",
    up: "Move up",
    down: "Move down",
    remove: "Remove",
    pilotHint:
      "Pays for the first three messages of new workspaces without their own AI access. Choose one model that costs at most €2 per million input and €10 per million output tokens.",
    pilotStatus: {
      ready: "On: New workspaces use this model.",
      not_assigned: "Off: Choose AI access and a model.",
      missing_key: "Off: Add a key to this AI access.",
      policy_refused: "Off: The AI policy does not allow this access.",
      missing_price:
        "Off: This model has no known price. Add it under “Model prices” in the AI settings.",
      price_above_limit:
        "Off: This model costs more than €2 or €10 per million tokens. Choose a cheaper model.",
    },
  },
};
