export const modelFailureEn = {
  "modelFailure.next.quota":
    "Wait until the provider resets the limit, or choose another model under Settings → AI & models.",
  "modelFailure.next.retrySoon": "Try again in a moment.",
  "modelFailure.next.retryIn": "Try again in about {wait}.",
  "modelFailure.next.toolSchema": "Ask an admin to check the tool definition of the connector.",
  "modelFailure.next.newConversation":
    "Continue in a new conversation or choose a model with a larger context.",
  "modelFailure.next.spendLimit":
    "An admin can raise the budget under Settings › Usage or continue without a limit this month.",
  "modelFailure.next.connectProvider": "Connect a provider under Settings → AI & models.",
  "modelFailure.next.replaceKey": "Replace the key under Settings → AI & models.",
  "modelFailure.next.otherModel":
    "Choose another model or add a fallback model under Settings → AI & models.",
  "modelFailure.wait.seconds": "{count} s",
  "modelFailure.wait.minutes": "{count} min",
  "modelFailure.wait.hours": "{count} h",
} as const;

export const modelFailureDe: Record<keyof typeof modelFailureEn, string> = {
  "modelFailure.next.quota":
    "Warte, bis der Anbieter das Limit zurücksetzt, oder wähl unter Einstellungen → KI & Modelle ein anderes Modell.",
  "modelFailure.next.retrySoon": "Versuch es gleich noch einmal.",
  "modelFailure.next.retryIn": "Versuch es in etwa {wait} noch einmal.",
  "modelFailure.next.toolSchema":
    "Bitte einen Administrator, die Tool-Definition des Konnektors zu prüfen.",
  "modelFailure.next.newConversation":
    "Mach in einer neuen Unterhaltung weiter oder wähl ein Modell mit größerem Kontext.",
  "modelFailure.next.spendLimit":
    "Ein Administrator kann das Budget unter Einstellungen › Nutzung erhöhen oder diesen Monat ohne Grenze weitermachen.",
  "modelFailure.next.connectProvider":
    "Verbinde unter Einstellungen → KI & Modelle einen Anbieter.",
  "modelFailure.next.replaceKey": "Ersetze den Schlüssel unter Einstellungen → KI & Modelle.",
  "modelFailure.next.otherModel":
    "Wähl unter Einstellungen → KI & Modelle ein anderes Modell oder hinterleg ein Ersatzmodell.",
  "modelFailure.wait.seconds": "{count} s",
  "modelFailure.wait.minutes": "{count} Min.",
  "modelFailure.wait.hours": "{count} Std.",
};
