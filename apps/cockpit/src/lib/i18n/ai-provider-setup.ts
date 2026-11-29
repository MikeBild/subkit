import type { AiProviderPreset } from "@shared/llm-providers.ts";

export interface AiProviderSetupCopy {
  choose: string;
  more: string;
  search: string;
  noMatch: string;
  back: string;
  protocol: string;
  baseUrl: string;
  model: string;
  key: string;
  optional: string;
  modelPlaceholder: string;
  baseUrlPlaceholder: string;
  keyHelp: string;
  localHelp: string;
  gatewayHelp: string;
  ownServer: string;
  protocolOpenai: string;
  protocolAnthropic: string;
  protocolOllama: string;
  help: string;
  advanced: string;
  setModel: string;
  submit: string;
  groups: Readonly<Record<AiProviderPreset["group"], string>>;
}

export const AI_PROVIDER_SETUP_COPY: Record<"de" | "en", AiProviderSetupCopy> = {
  de: {
    choose: "KI-Zugang wählen",
    more: "Weitere Anbieter",
    search: "Anbieter suchen",
    noMatch: "Kein passender Anbieter gefunden.",
    back: "Anbieter wechseln",
    protocol: "API-Protokoll",
    baseUrl: "Basis-URL",
    model: "Modell-ID",
    key: "API-Schlüssel",
    optional: "optional",
    modelPlaceholder: "Modell-ID",
    baseUrlPlaceholder: "https://gateway.example.test/v1",
    keyHelp: "Modell-ID und Schlüssel findest du in deinem Anbieterkonto.",
    localHelp: "Starte den Modellserver und lade das gewünschte Modell.",
    gatewayHelp:
      "Adresse, Modell-ID und Zugangsdaten erhältst du bei deiner Gateway-Administration.",
    ownServer: "Eigener Modellserver oder Gateway",
    protocolOpenai: "OpenAI-kompatibel",
    protocolAnthropic: "Anthropic-kompatibel",
    protocolOllama: "Ollama",
    help: "Hilfe zur Einrichtung",
    advanced: "Erweitert",
    setModel: "Modell-ID festlegen",
    submit: "Auswahl übernehmen",
    groups: {
      direct: "Direktanbieter",
      cloud: "Cloud",
      "eu-hosting": "EU-Hosting",
      gateway: "Gateways",
      local: "Lokaler Modellserver",
      custom: "Eigener Modellserver oder Gateway",
    },
  },
  en: {
    choose: "Choose AI access",
    more: "More providers",
    search: "Search providers",
    noMatch: "No matching provider found.",
    back: "Change provider",
    protocol: "API protocol",
    baseUrl: "Base URL",
    model: "Model ID",
    key: "API key",
    optional: "optional",
    modelPlaceholder: "Model ID",
    baseUrlPlaceholder: "https://gateway.example.test/v1",
    keyHelp: "Find the model ID and key in your provider account.",
    localHelp: "Start the model server and load the model you want to use.",
    gatewayHelp: "Get the address, model ID and credentials from your gateway administrator.",
    ownServer: "Own model server or gateway",
    protocolOpenai: "OpenAI-compatible",
    protocolAnthropic: "Anthropic-compatible",
    protocolOllama: "Ollama",
    help: "Setup help",
    advanced: "Advanced",
    setModel: "Set model ID",
    submit: "Save",
    groups: {
      direct: "Direct provider",
      cloud: "Cloud",
      "eu-hosting": "EU hosting",
      gateway: "Gateways",
      local: "Local model server",
      custom: "Own model server or gateway",
    },
  },
};
