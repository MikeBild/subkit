export const aiSetupEn = {
  "aiSetup.providers.title": "Providers",
  "aiSetup.providers.empty":
    "No provider connected yet. With an API key, SubKit is ready in a minute.",
  "aiSetup.providers.add": "Add provider",
  "aiSetup.providers.replaceKey": "Replace key",
  "aiSetup.providers.remove": "Remove",
  "aiSetup.providers.removeConfirm": "Remove {name}?",
  "aiSetup.providers.removeInUse":
    "{name} answers or stands in as fallback. Choose another model first.",
  "aiSetup.providers.cancel": "Cancel",
  "aiSetup.refusal.deleted":
    "This provider has been deleted in the meantime. Reload the page and add it again if you still need it.",
  "aiSetup.refusal.inUse":
    "This provider is still in use. Choose another one under “Model” and “Advanced” first.",
  "aiSetup.refusal.nameTaken":
    "Another provider already has this name. Reload the page and try again.",
  "aiSetup.refusal.workspaceKey":
    "This key belongs to the AI access of the workspace and cannot be replaced here. Change it there or ask your administrator.",
  "aiSetup.refusal.keyRequired":
    "The saved key does not apply to the new address. Enter the key for this address and save again.",
  "aiSetup.refusal.keyUnverified":
    "The new key could not be verified with the provider. Check the key and the base URL and try again.",
  "aiSetup.refusal.chooseModel":
    "SubKit could not pick a model for this provider. Choose a model and save again.",
  "aiSetup.refusal.enterModel":
    "The server did not return a list of its models. Enter the model ID and save again.",
  "aiSetup.refusal.certificates":
    "The saved certificates do not apply to the new address. Keep the previous base URL or ask your administrator to replace them.",
  "aiSetup.refusal.urlRefused":
    "Model servers on a local or private network are not allowed here. Enter a publicly reachable base URL or ask your administrator.",
  "aiSetup.refusal.urlRequired":
    "The address of the server is missing. Enter the base URL and save again.",
  "aiSetup.status.ok": "Connected",
  "aiSetup.status.key_rejected": "Key rejected – replace it",
  "aiSetup.status.unreachable": "Not reachable right now",
  "aiSetup.status.unsupported": "Connected, no model list",
  "aiSetup.status.policy_refused": "Blocked by the workspace policy",
  "aiSetup.subscription.title": "Claude or ChatGPT subscription?",
  "aiSetup.subscription.text":
    "Anthropic and OpenAI don’t let other apps such as SubKit use a Claude or ChatGPT subscription without their approval. SubKit therefore uses an API key billed by usage – your monthly budget below caps the cost.",
  "aiSetup.model.title": "Model",
  "aiSetup.model.help": "Applies to chat, workflows and tasks in this workspace.",
  "aiSetup.model.placeholder": "Choose a model",
  "aiSetup.model.search": "Search models",
  "aiSetup.model.none": "No model found",
  "aiSetup.model.waiting": "Connect a provider first.",
  "aiSetup.model.perReply": "about {amount} per reply",
  "aiSetup.model.perMillion": "{in} input · {out} output per 1M tokens",
  "aiSetup.model.unknownPrice": "Price unknown – not counted toward the budget",
  "aiSetup.model.setPrice": "Add price",
  "aiSetup.model.recommended": "Recommended",
  "aiSetup.model.economical": "Economical",
  "aiSetup.model.capable": "Capable",
  "aiSetup.model.overrides": "Some kinds of work use their own model under “Advanced”.",
  "aiSetup.model.reload": "Reload list",
  "aiSetup.model.useCustom": "Use “{model}” with {provider}",
  "aiSetup.model.customHint":
    "{provider} does not list its models. Type the model or deployment ID into the search field.",
  "aiSetup.model.saved": "Saved.",
  "aiSetup.model.saveFailed": "Could not save. Try again.",
  "aiSetup.tokens.explain":
    "Prices are per 1M tokens. A token is about three quarters of a word; a typical reply reads about 3,000 and writes about 600.",
  "aiSetup.fallback.title": "Fallback model",
  "aiSetup.fallback.toggle": "Use a fallback model",
  "aiSetup.fallback.help":
    "If the model is unreachable or the provider quota is used up, the fallback model answers.",
  "aiSetup.fallback.single": "Add a second provider so SubKit can switch over.",
  "aiSetup.budget.title": "Monthly budget",
  "aiSetup.budget.help":
    "When SubKit reaches the limit, chat, tasks and AI steps pause until the month ends or you raise it.",
  "aiSetup.budget.details": "Details in Usage",
  "aiSetup.advanced": "Advanced",
  "aiSetup.row.question": "AI",
  "aiSetup.row.value": "{model} via {provider}",
  "aiSetup.row.budget": "Budget {amount} per month",
  "aiSetup.row.none": "Not connected yet",
  "aiSetup.row.action": "Change",
  "aiSetup.providers.removeConsequence": "SubKit stops using this key.",
  "modelCheck.code.ai_connection_key_rejected":
    "The provider rejected the API key. Check that it is complete and still valid.",
  "modelCheck.code.ai_connection_quota_exhausted":
    "The key works, but there is no credit or quota left. Add credit with the provider or choose another model.",
  "modelCheck.code.ai_connection_model_not_found":
    "The provider doesn’t offer this model for your key. Choose another model.",
  "modelCheck.code.ai_connection_timeout":
    "The model didn’t answer within 20 seconds. Try again or choose another model.",
  "modelCheck.code.ai_connection_model_refused":
    "The model didn’t answer. Check the server address, the model and the key.",
  "modelCheck.suggestion": "{model} on the same connection answered.",
  "modelCheck.switch": "Switch to {model}",
  "modelCheck.continue": "Continue anyway",
  "modelCheck.terms": "Different data-use terms apply to {model}.",
  "modelCheck.termsLink": "Read the terms",
  "modelCheck.pending":
    "Your choice is saved. The check is still running, and the chat shows its result.",
  "modelCheck.chat.pending": "Checking {model} …",
  "modelCheck.chat.failed": "{model} didn’t pass the check.",
  "modelCheck.chat.open": "Open AI settings",
} as const;

export const aiSetupDe: Record<keyof typeof aiSetupEn, string> = {
  "aiSetup.providers.title": "Anbieter",
  "aiSetup.providers.empty":
    "Noch kein Anbieter verbunden. Mit einem API-Key ist SubKit in einer Minute bereit.",
  "aiSetup.providers.add": "Anbieter hinzufügen",
  "aiSetup.providers.replaceKey": "Schlüssel ersetzen",
  "aiSetup.providers.remove": "Entfernen",
  "aiSetup.providers.removeConfirm": "{name} entfernen?",
  "aiSetup.providers.removeInUse":
    "{name} antwortet gerade oder springt als Ersatz ein. Wähle zuerst ein anderes Modell.",
  "aiSetup.providers.cancel": "Abbrechen",
  "aiSetup.refusal.deleted":
    "Dieser Anbieter wurde inzwischen gelöscht. Lade die Seite neu und füge ihn neu hinzu, falls du ihn noch brauchst.",
  "aiSetup.refusal.inUse":
    "Dieser Anbieter wird noch verwendet. Wähle zuerst unter „Modell“ und „Erweitert“ einen anderen.",
  "aiSetup.refusal.nameTaken":
    "Ein anderer Anbieter trägt diesen Namen schon. Lade die Seite neu und versuche es erneut.",
  "aiSetup.refusal.workspaceKey":
    "Dieser Schlüssel gehört zum KI-Zugang des Arbeitsbereichs und lässt sich hier nicht ersetzen. Ändere ihn dort oder bitte deine Administration darum.",
  "aiSetup.refusal.keyRequired":
    "Der gespeicherte Schlüssel gilt nicht für die neue Adresse. Gib den Schlüssel für diese Adresse ein und speichere erneut.",
  "aiSetup.refusal.keyUnverified":
    "Der neue Schlüssel ließ sich beim Anbieter nicht prüfen. Prüfe Schlüssel und Basis-URL und versuche es erneut.",
  "aiSetup.refusal.chooseModel":
    "SubKit konnte für diesen Anbieter kein Modell auswählen. Wähle ein Modell und speichere erneut.",
  "aiSetup.refusal.enterModel":
    "Der Server hat keine Liste seiner Modelle geliefert. Gib die Modell-ID ein und speichere erneut.",
  "aiSetup.refusal.certificates":
    "Die hinterlegten Zertifikate gelten nicht für die neue Adresse. Behalte die bisherige Basis-URL oder bitte deine Administration, sie zu ersetzen.",
  "aiSetup.refusal.urlRefused":
    "Modellserver im lokalen oder privaten Netz sind hier nicht erlaubt. Gib eine öffentlich erreichbare Basis-URL ein oder frage deine Administration.",
  "aiSetup.refusal.urlRequired":
    "Die Adresse des Servers fehlt. Gib die Basis-URL ein und speichere erneut.",
  "aiSetup.status.ok": "Verbunden",
  "aiSetup.status.key_rejected": "Schlüssel abgelehnt – bitte ersetzen",
  "aiSetup.status.unreachable": "Gerade nicht erreichbar",
  "aiSetup.status.unsupported": "Verbunden, ohne Modellliste",
  "aiSetup.status.policy_refused": "Durch die Richtlinie des Arbeitsbereichs gesperrt",
  "aiSetup.subscription.title": "Claude- oder ChatGPT-Abo?",
  "aiSetup.subscription.text":
    "Anthropic und OpenAI erlauben Apps anderer Anbieter wie SubKit nicht, ohne ihre Freigabe ein Claude- oder ChatGPT-Abo zu nutzen. SubKit nutzt deshalb einen API-Key, der nach Verbrauch abgerechnet wird – dein Monatsbudget unten begrenzt die Kosten.",
  "aiSetup.model.title": "Modell",
  "aiSetup.model.help": "Gilt für Chat, Workflows und Aufgaben in diesem Arbeitsbereich.",
  "aiSetup.model.placeholder": "Modell wählen",
  "aiSetup.model.search": "Modell suchen",
  "aiSetup.model.none": "Kein Modell gefunden",
  "aiSetup.model.waiting": "Verbinde zuerst einen Anbieter.",
  "aiSetup.model.perReply": "ca. {amount} pro Antwort",
  "aiSetup.model.perMillion": "{in} lesen · {out} schreiben je 1 Mio. Tokens",
  "aiSetup.model.unknownPrice": "Preis unbekannt – zählt nicht ins Budget",
  "aiSetup.model.setPrice": "Preis eintragen",
  "aiSetup.model.recommended": "Empfohlen",
  "aiSetup.model.economical": "Günstig",
  "aiSetup.model.capable": "Stark",
  "aiSetup.model.overrides": "Einzelne Arbeiten nutzen ein eigenes Modell unter „Erweitert“.",
  "aiSetup.model.reload": "Liste neu laden",
  "aiSetup.model.useCustom": "„{model}“ bei {provider} verwenden",
  "aiSetup.model.customHint":
    "{provider} liefert keine Modellliste. Tippe die Modell- oder Deployment-ID ins Suchfeld.",
  "aiSetup.model.saved": "Gespeichert.",
  "aiSetup.model.saveFailed": "Speichern hat nicht geklappt. Versuch es noch einmal.",
  "aiSetup.tokens.explain":
    "Preise gelten je 1 Mio. Tokens. Ein Token ist etwa ein Dreiviertel-Wort; eine typische Antwort liest rund 3.000 und schreibt rund 600.",
  "aiSetup.fallback.title": "Ersatzmodell",
  "aiSetup.fallback.toggle": "Ersatzmodell verwenden",
  "aiSetup.fallback.help":
    "Ist das Modell nicht erreichbar oder das Kontingent beim Anbieter aufgebraucht, antwortet das Ersatzmodell.",
  "aiSetup.fallback.single": "Füge einen zweiten Anbieter hinzu, damit SubKit ausweichen kann.",
  "aiSetup.budget.title": "Monatsbudget",
  "aiSetup.budget.help":
    "Erreicht SubKit die Grenze, pausieren Chat, Aufgaben und KI-Schritte bis zum Monatsende oder bis du sie erhöhst.",
  "aiSetup.budget.details": "Details unter „Nutzung“",
  "aiSetup.advanced": "Erweitert",
  "aiSetup.row.question": "KI",
  "aiSetup.row.value": "{model} über {provider}",
  "aiSetup.row.budget": "Budget {amount} im Monat",
  "aiSetup.row.none": "Noch nicht verbunden",
  "aiSetup.row.action": "Ändern",
  "aiSetup.providers.removeConsequence": "SubKit nutzt diesen Schlüssel danach nicht mehr.",
  "modelCheck.code.ai_connection_key_rejected":
    "Der Anbieter hat den Zugangsschlüssel abgelehnt. Prüfe, ob er vollständig und noch gültig ist.",
  "modelCheck.code.ai_connection_quota_exhausted":
    "Der Schlüssel funktioniert, aber es ist kein Guthaben oder Kontingent mehr übrig. Lade beim Anbieter Guthaben auf oder wähle ein anderes Modell.",
  "modelCheck.code.ai_connection_model_not_found":
    "Der Anbieter bietet dieses Modell für deinen Schlüssel nicht an. Wähle ein anderes Modell.",
  "modelCheck.code.ai_connection_timeout":
    "Das Modell hat nicht innerhalb von 20 Sekunden geantwortet. Versuch es noch einmal oder wähle ein anderes Modell.",
  "modelCheck.code.ai_connection_model_refused":
    "Das Modell hat nicht geantwortet. Prüfe Serveradresse, Modell und Schlüssel.",
  "modelCheck.suggestion": "{model} auf derselben Verbindung hat geantwortet.",
  "modelCheck.switch": "Zu {model} wechseln",
  "modelCheck.continue": "Trotzdem fortfahren",
  "modelCheck.terms": "Für {model} gelten andere Bedingungen zur Nutzung deiner Daten.",
  "modelCheck.termsLink": "Bedingungen lesen",
  "modelCheck.pending":
    "Deine Wahl ist gespeichert. Die Prüfung läuft noch, der Chat zeigt dir das Ergebnis.",
  "modelCheck.chat.pending": "{model} wird geprüft …",
  "modelCheck.chat.failed": "{model} hat die Prüfung nicht bestanden.",
  "modelCheck.chat.open": "KI-Einstellungen öffnen",
};
