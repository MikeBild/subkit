export const settingsAiEn = {
  "settings.ai.connections.existing": "Saved connections",
  "settings.ai.runtime.options": "Runtime options",
  "settings.ai.provider.question": "Which AI provider do you use?",
  "settings.ai.provider.help":
    "The provider supplies the AI. It bills you for the use, not SubKit.",
  "settings.ai.provider.later": "You can switch at any time later.",
  "settings.ai.provider.selected": "Selected",
  "settings.ai.provider.switch": "Switch",
  "settings.ai.testResponsesEnabled": "AI test mode is active. SubKit replies with sample text.",
  "settings.ai.testResponsesBlocked":
    "AI test mode is selected. Test responses are blocked here. Choose an AI provider for this workspace.",
  "settings.ai.provider.storedKey": "A key for {provider} is already stored.",
  "settings.ai.provider.openai": "OpenAI",
  "settings.ai.provider.openai.line": "The company behind ChatGPT. A good start for most people.",
  "settings.ai.provider.anthropic": "Anthropic",
  "settings.ai.provider.anthropic.line":
    "The company behind Claude. Strong with long texts and careful answers.",
  "settings.ai.provider.gemini": "Google Gemini",
  "settings.ai.provider.gemini.line": "Google's AI. Good if you already work with Google.",
  "settings.ai.provider.azure": "Azure OpenAI",
  "settings.ai.provider.azure.line":
    "OpenAI through Microsoft. For companies that book everything with Microsoft.",
  "settings.ai.provider.bedrock": "AWS Bedrock",
  "settings.ai.provider.bedrock.line":
    "Various AI models through Amazon. For companies with an Amazon account.",
  "settings.ai.provider.vertex": "Google Vertex",
  "settings.ai.provider.vertex.line":
    "Gemini through Google Cloud. For companies with a Google Cloud contract.",
  "settings.ai.provider.ai_gateway": "AI gateway",
  "settings.ai.provider.ai_gateway.line":
    "One collection point for many providers with one access. Usually your IT sets it up.",
  "settings.ai.provider.mock": "AI test mode",
  "settings.ai.provider.mock.line":
    "SubKit simulates AI responses with sample text. There are no model charges.",
  "settings.ai.provider.mockHint": "Choose an AI provider to use a model for chat and workflows.",
  "settings.ai.provider.itHint":
    "For this provider you need a few details from your IT. We ask for them right below.",
  "settings.ai.azure.resource": "Resource name",
  "settings.ai.azure.resourceHelp": "Shown in the Azure portal at your OpenAI service.",
  "settings.ai.bedrock.region": "Data centre (region)",
  "settings.ai.bedrock.regionHelp": "For example “eu-central-1” for Frankfurt.",
  "settings.ai.vertex.project": "Project",
  "settings.ai.vertex.location": "Location",
  "settings.ai.vertex.help": "Both are shown in the Google Cloud console.",
  "settings.ai.model.question": "Which model should {provider} use?",
  "settings.ai.model.help":
    "A model is a version of the AI. Larger models are smarter, but slower and more expensive.",
  "settings.ai.model.label": "Model",
  "settings.ai.badge.recommended": "Recommended",
  "settings.ai.badge.economical": "Economical",
  "settings.ai.badge.capable": "Capable",
  "settings.ai.model.price": "about {amount} per 1M text pieces",
  "settings.ai.model.priceShort": "about {amount}",
  "settings.ai.model.priceDetail":
    "Reading: about {inPrice} · Writing: about {outPrice} per 1M text pieces. What the AI writes costs more than what it reads.",
  "settings.ai.model.priceUnknown": "No price stored",
  "settings.ai.model.priceSource": "Prices from the price list",
  "settings.ai.model.default": "Default model of {provider}",
  "settings.ai.model.defaultHelp":
    "{provider} chooses. If the provider changes its default model, it changes here too.",
  "settings.ai.model.custom": "Enter another model by name",
  "settings.ai.model.customPlaceholder": "e.g. gpt-4.1-mini",
  "settings.ai.tokens.what": "What are text pieces?",
  "settings.ai.tokens.explain":
    "AI providers do not bill by words but by text pieces (technical term: tokens). A piece is roughly three quarters of a word. 1 million pieces are about 750,000 words, around ten thick books. A normal chat answer needs only a few hundred.",
  "settings.ai.fallback.question": "What happens if {provider} fails?",
  "settings.ai.fallback.toggle": "Use a replacement provider",
  "settings.ai.fallback.off": "If {provider} fails, the step stops with an error message.",
  "settings.ai.fallback.on":
    "If {provider} fails or its quota is used up, the replacement takes over.",
  "settings.ai.fallback.provider": "Replacement provider",
  "settings.ai.fallback.hint": "The replacement needs its own access key with that provider.",
  "settings.ai.fallback.same":
    "Choose a provider other than {provider}. Otherwise the replacement fails at the same time.",
  "settings.ai.model.defaultNamed": "Default – {model}",
  "settings.ai.summarize.question": "Which AI summarises long conversations?",
  "settings.ai.summarize.help":
    "Summaries run in the background whenever a conversation gets long. A small, cheap model is usually enough.",
  "settings.ai.summarize.provider": "Provider for summaries",
  "settings.ai.summarize.primary": "Same as the main model ({provider})",
  "settings.ai.suggestion.question": "Which model suggests the next questions?",
  "settings.ai.suggestion.help":
    "After each reply, {provider} proposes follow-up questions. This runs often, so a cheap model keeps costs down.",
  "settings.ai.key.question": "Is the access key for {provider} stored?",
  "settings.ai.key.help":
    "SubKit signs in to {provider} with the key. You get it in your account at {provider}.",
  "settings.ai.key.where": "Where do I find the key?",
  "settings.ai.key.store": "Store key",
  "settings.ai.key.replace": "Replace key",
  "settings.ai.key.covered": "Not needed · the key for {provider} is already stored",
  "settings.ai.key.security":
    "SubKit stores the key encrypted and never shows it again. Do not type it into the chat and do not share it by e-mail.",
  "settings.ai.key.replaceNote":
    "After saving, only the new key applies. Best delete the old one at {provider} too.",
  "settings.ai.key.readOnly": "Stored (only administrators can replace it)",
  "settings.ai.key.mock": "In test mode you need no key.",
  "settings.ai.key.elsewhere":
    "This provider signs in with details from your IT. You can find them under “Advanced settings”.",
} as const;

export const settingsAiDe: Record<keyof typeof settingsAiEn, string> = {
  "settings.ai.connections.existing": "Gespeicherte Verbindungen",
  "settings.ai.runtime.options": "Laufzeitoptionen",
  "settings.ai.provider.question": "Welchen KI-Anbieter nutzt du?",
  "settings.ai.provider.help":
    "Der Anbieter liefert die KI. Er stellt dir die Nutzung in Rechnung, nicht SubKit.",
  "settings.ai.provider.later": "Du kannst später jederzeit wechseln.",
  "settings.ai.provider.selected": "Ausgewählt",
  "settings.ai.provider.switch": "Umstellen",
  "settings.ai.testResponsesEnabled":
    "Der KI-Testmodus ist aktiv. SubKit antwortet mit Beispieltexten.",
  "settings.ai.testResponsesBlocked":
    "Der KI-Testmodus ist ausgewählt. Testantworten sind hier gesperrt. Wähle einen KI-Anbieter für diesen Arbeitsbereich.",
  "settings.ai.provider.storedKey": "Für {provider} ist bereits ein Schlüssel hinterlegt.",
  "settings.ai.provider.openai": "OpenAI",
  "settings.ai.provider.openai.line": "Die Firma hinter ChatGPT. Ein guter Start für die meisten.",
  "settings.ai.provider.anthropic": "Anthropic",
  "settings.ai.provider.anthropic.line":
    "Die Firma hinter Claude. Stark bei langen Texten und sorgfältigen Antworten.",
  "settings.ai.provider.gemini": "Google Gemini",
  "settings.ai.provider.gemini.line": "Die KI von Google. Gut, wenn du schon mit Google arbeitest.",
  "settings.ai.provider.azure": "Azure OpenAI",
  "settings.ai.provider.azure.line":
    "OpenAI über Microsoft. Für Firmen, die alles bei Microsoft gebucht haben.",
  "settings.ai.provider.bedrock": "AWS Bedrock",
  "settings.ai.provider.bedrock.line":
    "Verschiedene KI-Modelle über Amazon. Für Firmen mit Amazon-Konto.",
  "settings.ai.provider.vertex": "Google Vertex",
  "settings.ai.provider.vertex.line":
    "Gemini über Google Cloud. Für Firmen mit Google-Cloud-Vertrag.",
  "settings.ai.provider.ai_gateway": "KI-Gateway",
  "settings.ai.provider.ai_gateway.line":
    "Eine Sammelstelle für viele Anbieter mit einem Zugang. Meist richtet sie deine IT ein.",
  "settings.ai.provider.mock": "KI-Testmodus",
  "settings.ai.provider.mock.line":
    "SubKit simuliert KI-Antworten mit Beispieltexten. Dafür fallen keine Modellkosten an.",
  "settings.ai.provider.mockHint":
    "Wähle einen KI-Anbieter, wenn Chat und Workflows mit einem KI-Modell arbeiten sollen.",
  "settings.ai.provider.itHint":
    "Für diesen Anbieter brauchst du ein paar Angaben von deiner IT. Wir fragen sie gleich ab.",
  "settings.ai.azure.resource": "Name der Ressource",
  "settings.ai.azure.resourceHelp": "Steht im Azure-Portal bei deinem OpenAI-Dienst.",
  "settings.ai.bedrock.region": "Rechenzentrum (Region)",
  "settings.ai.bedrock.regionHelp": "Zum Beispiel „eu-central-1“ für Frankfurt.",
  "settings.ai.vertex.project": "Projekt",
  "settings.ai.vertex.location": "Standort",
  "settings.ai.vertex.help": "Beides steht in der Google-Cloud-Konsole.",
  "settings.ai.model.question": "Welches Modell soll {provider} verwenden?",
  "settings.ai.model.help":
    "Ein Modell ist eine Version der KI. Größere Modelle sind klüger, aber langsamer und teurer.",
  "settings.ai.model.label": "Modell",
  "settings.ai.badge.recommended": "Empfohlen",
  "settings.ai.badge.economical": "Günstig",
  "settings.ai.badge.capable": "Leistungsstark",
  "settings.ai.model.price": "ca. {amount} pro 1 Mio. Textbausteine",
  "settings.ai.model.priceShort": "ca. {amount}",
  "settings.ai.model.priceDetail":
    "Lesen: ca. {inPrice} · Schreiben: ca. {outPrice} je 1 Mio. Textbausteine. Was die KI schreibt, kostet mehr als das, was sie liest.",
  "settings.ai.model.priceUnknown": "Preis nicht hinterlegt",
  "settings.ai.model.priceSource": "Preise aus der Preisliste",
  "settings.ai.model.default": "Standardmodell von {provider}",
  "settings.ai.model.defaultHelp":
    "{provider} wählt selbst. Wechselt der Anbieter sein Standardmodell, wechselt es hier mit.",
  "settings.ai.model.custom": "Anderes Modell per Namen eingeben",
  "settings.ai.model.customPlaceholder": "z. B. gpt-4.1-mini",
  "settings.ai.tokens.what": "Was sind Textbausteine?",
  "settings.ai.tokens.explain":
    "KI-Anbieter rechnen nicht nach Wörtern ab, sondern nach Textbausteinen (Fachwort: Tokens). Ein Baustein ist ungefähr ein Dreiviertel-Wort. 1 Million Bausteine sind etwa 750.000 Wörter, also rund zehn dicke Bücher. Eine normale Chat-Antwort braucht nur wenige hundert.",
  "settings.ai.fallback.question": "Was passiert, falls {provider} ausfällt?",
  "settings.ai.fallback.toggle": "Ersatzanbieter verwenden",
  "settings.ai.fallback.off":
    "Fällt {provider} aus, bricht der Schritt mit einer Fehlermeldung ab.",
  "settings.ai.fallback.on":
    "Fällt {provider} aus oder ist das Kontingent dort aufgebraucht, übernimmt der Ersatz.",
  "settings.ai.fallback.provider": "Ersatzanbieter",
  "settings.ai.fallback.hint":
    "Für den Ersatz brauchst du einen eigenen Zugangsschlüssel bei diesem Anbieter.",
  "settings.ai.fallback.same":
    "Wähl einen anderen Anbieter als {provider}. Sonst fällt der Ersatz gleichzeitig mit aus.",
  "settings.ai.model.defaultNamed": "Standard – {model}",
  "settings.ai.summarize.question": "Welche KI fasst lange Gespräche zusammen?",
  "settings.ai.summarize.help":
    "Zusammenfassungen laufen im Hintergrund, sobald ein Gespräch lang wird. Meist genügt ein kleines, günstiges Modell.",
  "settings.ai.summarize.provider": "Anbieter für Zusammenfassungen",
  "settings.ai.summarize.primary": "Wie Hauptmodell ({provider})",
  "settings.ai.suggestion.question": "Welches Modell schlägt die nächsten Fragen vor?",
  "settings.ai.suggestion.help":
    "Nach jeder Antwort schlägt {provider} passende Anschlussfragen vor. Das läuft oft; ein günstiges Modell hält die Kosten niedrig.",
  "settings.ai.key.question": "Ist der Zugangsschlüssel für {provider} hinterlegt?",
  "settings.ai.key.help":
    "Mit dem Schlüssel meldet sich SubKit bei {provider} an. Du bekommst ihn in deinem Konto bei {provider}.",
  "settings.ai.key.where": "Wo finde ich den Schlüssel?",
  "settings.ai.key.store": "Schlüssel hinterlegen",
  "settings.ai.key.replace": "Schlüssel ersetzen",
  "settings.ai.key.covered": "Nicht nötig · Schlüssel bei {provider} ist schon hinterlegt",
  "settings.ai.key.security":
    "SubKit speichert den Schlüssel verschlüsselt und zeigt ihn nie wieder an. Gib ihn nicht in den Chat ein und teil ihn nicht per E-Mail.",
  "settings.ai.key.replaceNote":
    "Nach dem Speichern gilt nur noch der neue Schlüssel. Den alten löschst du am besten auch bei {provider}.",
  "settings.ai.key.readOnly": "Hinterlegt (nur Administratoren können ihn ersetzen)",
  "settings.ai.key.mock": "Im Testmodus brauchst du keinen Schlüssel.",
  "settings.ai.key.elsewhere":
    "Dieser Anbieter meldet sich mit Angaben deiner IT an. Du findest sie unter „Erweiterte Einstellungen“.",
};
