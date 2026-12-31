export const PROVIDER_FAILURE_NOTICES = {
  unsupported: {
    de: "Das eingestellte KI-Modell unterstützt diese Anfrage nicht, deshalb kam keine Antwort. Wähle unter Einstellungen → KI & Modelle ein anderes Modell oder hinterlege ein Ersatzmodell und sende deine Nachricht dann erneut.",
    en: "The configured AI model does not support this request, so no answer was produced. Choose another model or add a fallback model under Settings → AI & models, then send your message again.",
  },
  model: {
    de: "Das eingestellte KI-Modell ist beim Anbieter nicht verfügbar, deshalb kam keine Antwort. Wähle unter Einstellungen → KI & Modelle ein verfügbares Modell und sende deine Nachricht dann erneut.",
    en: "The configured AI model is not available at the provider, so no answer was produced. Choose an available model under Settings → AI & models, then send your message again.",
  },
  key: {
    de: "Der KI-Anbieter hat deinen API-Key abgelehnt, deshalb kam keine Antwort. Ersetze den Schlüssel unter Einstellungen → KI & Modelle und sende deine Nachricht dann erneut.",
    en: "The AI provider rejected your API key, so no answer was produced. Replace the key under Settings → AI & models, then send your message again.",
  },
  access: {
    de: "Für diesen Arbeitsbereich ist noch kein KI-Zugang eingerichtet, deshalb kam keine Antwort. Verbinde unter Einstellungen → KI & Modelle einen Anbieter und sende deine Nachricht dann erneut.",
    en: "This workspace has no AI access yet, so no answer was produced. Connect a provider under Settings → AI & models, then send your message again.",
  },
  refused: {
    de: "Der KI-Anbieter hat die Anfrage abgelehnt, deshalb kam keine Antwort. Wähle unter Einstellungen → KI & Modelle ein anderes Modell oder beginne eine neue Unterhaltung.",
    en: "The AI provider refused the request, so no answer was produced. Choose another model under Settings → AI & models, or start a new conversation.",
  },
  provider: {
    de: "Der KI-Anbieter hat nicht geantwortet, deshalb kam keine Antwort. Prüfe Anbieter und Modell unter Einstellungen → KI & Modelle und sende deine Nachricht dann erneut.",
    en: "The AI provider did not answer, so no answer was produced. Check the provider and model under Settings → AI & models, then send your message again.",
  },
} as const;
