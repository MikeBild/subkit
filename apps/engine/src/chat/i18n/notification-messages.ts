type Name = string | null;

export interface NotificationCopy {
  runFailed: (name: Name) => string;
  runRefused: (name: Name) => string;
  runStopped: (name: Name) => string;
  runTimedOut: (name: Name) => string;
  runFinished: (name: Name) => string;
  workflowChanged: (name: Name) => string;
  schedulePaused: (name: Name) => string;
  taskStarted: (name: Name) => string;
  taskQuestion: (name: Name) => string;
  taskBudget: (name: Name) => string;
  taskAiAccess: (name: Name) => string;
  taskOnHold: (name: Name) => string;
  taskDone: (name: Name) => string;
  taskFailed: (name: Name) => string;
  taskFailure: { turn_limit_reached: string; deadline_exceeded: string; question_expired: string };
  grantExpiring: (name: Name) => string;
  connectorSignIn: (name: Name) => string;
  connectorWorks: (name: Name) => string;
  connectorProblem: (name: Name) => string;
  signInFailed: (name: Name) => string;
  fixProposed: (name: Name) => string;
  fixApplied: (name: Name) => string;
  reasonCode: (code: string) => string;
}

const en: NotificationCopy = {
  runFailed: (name) => (name ? `A run of “${name}” failed` : "A run failed"),
  runRefused: (name) => (name ? `A run of “${name}” was not started` : "A run was not started"),
  runStopped: (name) => (name ? `A run of “${name}” was stopped` : "A run was stopped"),
  runTimedOut: (name) =>
    name ? `A run of “${name}” took too long and was ended` : "A run took too long and was ended",
  runFinished: (name) => (name ? `A run of “${name}” is done` : "A run is done"),
  workflowChanged: (name) => (name ? `“${name}” was changed` : "A workflow was changed"),
  schedulePaused: (name) =>
    name ? `The schedule of “${name}” was paused` : "A schedule was paused",
  taskStarted: (name) => (name ? `The task “${name}” has started` : "A task has started"),
  taskQuestion: (name) => (name ? `“${name}” has a question for you` : "A task has a question"),
  taskBudget: (name) =>
    name
      ? `“${name}” is waiting because the AI budget is used up`
      : "A task is waiting because the AI budget is used up",
  taskAiAccess: (name) =>
    name
      ? `“${name}” is waiting because no AI provider is connected`
      : "A task is waiting because no AI provider is connected",
  taskOnHold: (name) =>
    name ? `“${name}” is on hold and waiting for you` : "A task is on hold and waiting for you",
  taskDone: (name) => (name ? `The task “${name}” is done` : "A task is done"),
  taskFailed: (name) => (name ? `The task “${name}” failed` : "A task failed"),
  taskFailure: {
    turn_limit_reached: "The run used all its rounds without a result.",
    deadline_exceeded: "The run took longer than allowed.",
    question_expired: "The run asked a question that nobody answered in time.",
  },
  grantExpiring: (name) =>
    name
      ? `The standing permission for “${name}” expires soon`
      : "A standing permission expires soon",
  connectorSignIn: (name) =>
    name ? `The connector “${name}” needs a new sign-in` : "A connector needs a new sign-in",
  connectorWorks: (name) =>
    name ? `The connector “${name}” works again` : "A connector works again",
  connectorProblem: (name) =>
    name ? `The connector “${name}” has a problem` : "A connector has a problem",
  signInFailed: (name) =>
    name ? `The sign-in for “${name}” did not work` : "A sign-in did not work",
  fixProposed: (name) => (name ? `A fix is proposed for “${name}”` : "A fix is proposed"),
  fixApplied: (name) => (name ? `A fix was applied to “${name}”` : "A fix was applied"),
  reasonCode: (code) => `Reason: ${code}`,
};

const de: NotificationCopy = {
  runFailed: (name) =>
    name ? `Ein Run von „${name}“ ist fehlgeschlagen` : "Ein Run ist fehlgeschlagen",
  runRefused: (name) =>
    name ? `Ein Run von „${name}“ wurde nicht gestartet` : "Ein Run wurde nicht gestartet",
  runStopped: (name) =>
    name ? `Ein Run von „${name}“ wurde abgebrochen` : "Ein Run wurde abgebrochen",
  runTimedOut: (name) =>
    name
      ? `Ein Run von „${name}“ hat zu lange gedauert und wurde beendet`
      : "Ein Run hat zu lange gedauert und wurde beendet",
  runFinished: (name) => (name ? `Ein Run von „${name}“ ist fertig` : "Ein Run ist fertig"),
  workflowChanged: (name) => (name ? `„${name}“ wurde geändert` : "Ein Workflow wurde geändert"),
  schedulePaused: (name) =>
    name ? `Der Zeitplan von „${name}“ wurde pausiert` : "Ein Zeitplan wurde pausiert",
  taskStarted: (name) =>
    name ? `Die Aufgabe „${name}“ ist gestartet` : "Eine Aufgabe ist gestartet",
  taskQuestion: (name) =>
    name ? `„${name}“ hat eine Frage an dich` : "Eine Aufgabe hat eine Frage an dich",
  taskBudget: (name) =>
    name
      ? `„${name}“ wartet, weil das KI-Budget aufgebraucht ist`
      : "Eine Aufgabe wartet, weil das KI-Budget aufgebraucht ist",
  taskAiAccess: (name) =>
    name
      ? `„${name}“ wartet, weil kein KI-Anbieter verbunden ist`
      : "Eine Aufgabe wartet, weil kein KI-Anbieter verbunden ist",
  taskOnHold: (name) =>
    name
      ? `„${name}“ ist angehalten und wartet auf dich`
      : "Eine Aufgabe ist angehalten und wartet auf dich",
  taskDone: (name) => (name ? `Die Aufgabe „${name}“ ist erledigt` : "Eine Aufgabe ist erledigt"),
  taskFailed: (name) =>
    name ? `Die Aufgabe „${name}“ ist fehlgeschlagen` : "Eine Aufgabe ist fehlgeschlagen",
  taskFailure: {
    turn_limit_reached: "Der Run hat alle Runden verbraucht, ohne ein Ergebnis zu liefern.",
    deadline_exceeded: "Der Run hat länger gedauert als erlaubt.",
    question_expired: "Der Run hat eine Frage gestellt, die niemand rechtzeitig beantwortet hat.",
  },
  grantExpiring: (name) =>
    name ? `Die Dauererlaubnis für „${name}“ läuft bald ab` : "Eine Dauererlaubnis läuft bald ab",
  connectorSignIn: (name) =>
    name
      ? `Der Connector „${name}“ braucht eine neue Anmeldung`
      : "Ein Connector braucht eine neue Anmeldung",
  connectorWorks: (name) =>
    name ? `Der Connector „${name}“ funktioniert wieder` : "Ein Connector funktioniert wieder",
  connectorProblem: (name) =>
    name ? `Der Connector „${name}“ hat ein Problem` : "Ein Connector hat ein Problem",
  signInFailed: (name) =>
    name ? `Die Anmeldung für „${name}“ hat nicht geklappt` : "Eine Anmeldung hat nicht geklappt",
  fixProposed: (name) =>
    name ? `Für „${name}“ ist eine Korrektur vorgeschlagen` : "Eine Korrektur ist vorgeschlagen",
  fixApplied: (name) =>
    name ? `Für „${name}“ wurde eine Korrektur angewandt` : "Eine Korrektur wurde angewandt",
  reasonCode: (code) => `Grund: ${code}`,
};

export const NOTIFICATION_COPY: Record<"de" | "en", NotificationCopy> = { de, en };
