export type ConversationPromptLocale = "de" | "en";

export const GERMAN_PRODUCT_VOCABULARY =
  "PRODUCT VOCABULARY: in German text keep the product nouns Run, Workflow, Connector and Skill in English and call a task „Aufgabe“; hyphenate compounds („Run-Verlauf“, „Probe-Run“, „Aufgaben-Run“) and never write „Lauf“, „Joblauf“, „Task-Lauf“ or „Aufgabenlauf“.";

export interface SuggestionExamples {
  runTests: string;
  tryIt: string;
  goAhead: string;
  commit: string;
  continueWord: string;
}

export const SUGGESTION_EXAMPLES: Readonly<
  Record<ConversationPromptLocale, Readonly<SuggestionExamples>>
> = {
  en: {
    runTests: "run the tests",
    tryIt: "try it out",
    goAhead: "'yes' or 'go ahead'",
    commit: "'save it' or 'run it once'",
    continueWord: "continue",
  },
  de: {
    runTests: "führ die Tests aus",
    tryIt: "probier es aus",
    goAhead: "'ja' oder 'mach weiter'",
    commit: "'speicher es' oder 'führ es einmal aus'",
    continueWord: "weiter",
  },
};

export const SUGGESTION_NEXT_TURN_NUDGE: Readonly<Record<ConversationPromptLocale, string>> = {
  en: "What would I type next?",
  de: "Was würde ich als Nächstes schreiben?",
};

export const TITLE_IMPERATIVE_VERBS: Readonly<Record<ConversationPromptLocale, string>> = {
  en: "Build, Run, Check, Repair, Explain, ...",
  de: "Erstelle, Führe aus, Prüfe, Repariere, Erkläre, ...",
};

export interface CapabilityGapSuggestionCopy {
  connector: (service: string | null) => string;
  vendorRecipe: (client: string | null) => string;
  workflow: string;
  support: (capability: string) => string;
}

export const CAPABILITY_GAP_SUGGESTION_COPY: Readonly<
  Record<ConversationPromptLocale, Readonly<CapabilityGapSuggestionCopy>>
> = {
  en: {
    connector: (service) => `Set up a connector for ${service || "this service"}`,
    vendorRecipe: (client) => `Add a verified recipe for ${client || "this client"}`,
    workflow: "Build a workflow for that",
    support: (capability) => `Add support for ${capability}`,
  },
  de: {
    connector: (service) => `Richte einen Connector für ${service || "diesen Dienst"} ein`,
    vendorRecipe: (client) => `Ergänze ein geprüftes Rezept für ${client || "diesen Client"}`,
    workflow: "Bau dafür einen Workflow",
    support: (capability) => `Ergänze Unterstützung für ${capability}`,
  },
};
