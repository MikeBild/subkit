import { RUN_STATE_WORDS_DE, RUN_STATE_WORDS_EN } from "../task-run-words";

export const taskRunEn = {
  "chat.taskRun.unnamed": "Task",
  "chat.taskRun.continues": "SubKit continues",
  "chat.taskRun.runOf": "Run of {date}",
  "chat.taskRun.state.running": RUN_STATE_WORDS_EN.running,
  "chat.taskRun.state.waiting": RUN_STATE_WORDS_EN.waiting,
  "chat.taskRun.state.sleeping": RUN_STATE_WORDS_EN.sleeping,
  "chat.taskRun.state.result_ready": RUN_STATE_WORDS_EN.result_ready,
  "chat.taskRun.state.completed": RUN_STATE_WORDS_EN.completed,
  "chat.taskRun.state.aborted": RUN_STATE_WORDS_EN.aborted,
  "chat.taskRun.state.failed": RUN_STATE_WORDS_EN.failed,
  "chat.taskRun.now": "Now: {step}",
  "chat.taskRun.nextCheck": "Next check {time}",
  "chat.taskRun.abort": "Stop",
  "chat.taskRun.abort.object": "run",
  "chat.taskRun.abort.failed": "The run could not be stopped, try again.",
  "chat.taskRun.unavailable": "This run cannot be loaded right now.",
  "chat.taskRun.scope": "Messages stay within what the task allows.",
  "chat.taskRun.decidedByOthers": "Only the owner of the task or an admin can give this approval.",
  "chat.taskRun.confirm.label": "Review result",
  "chat.taskRun.confirm.question": "Does the result meet the goal “{goal}”?",
  "chat.taskRun.confirm.notYet": "Comes up once the steps before it are finished.",
  "chat.taskRun.summary.working": "The steps before the result review are still under way.",
  "chat.runApproval.title": "The run is waiting for your go-ahead",
  "chat.runApproval.task": "Task: {name}",
  "chat.runApproval.open": "Open decision",
  "chat.runStop.named":
    "Stop the run {run} of the workflow “{name}”. Steps that already ran are not undone.",
  "chat.runStop.run": "Stop the workflow run {run}. Steps that already ran are not undone.",
  "chat.runStop.unnamed": "Stop this workflow run. Steps that already ran are not undone.",
  "chat.taskAction.task.named": "the task “{name}”",
  "chat.taskAction.task.unnamed": "this task",
  "chat.taskAction.run": "Start a run of {task} now, in its own conversation.",
  "chat.taskAction.abort": "Stop the current run of {task} for good.",
  "chat.taskAction.pause":
    "Pause {task}: no run starts, and a running run sleeps until it is resumed.",
  "chat.taskAction.resume":
    "Resume {task}: runs may start again, and a run that slept through the pause continues.",
  "chat.taskAction.update": "Save the changes to {task}.",
  "chat.taskAction.create": "Save the new task “{name}”, which runs only when someone starts it.",
  "chat.taskAction.createScheduled":
    "Save the new task “{name}” with its schedule, which needs your standing permission to start on its own.",
} as const;

export const taskRunDe: Record<keyof typeof taskRunEn, string> = {
  "chat.taskRun.unnamed": "Aufgabe",
  "chat.taskRun.continues": "SubKit arbeitet weiter",
  "chat.taskRun.runOf": "Run vom {date}",
  "chat.taskRun.state.running": RUN_STATE_WORDS_DE.running,
  "chat.taskRun.state.waiting": RUN_STATE_WORDS_DE.waiting,
  "chat.taskRun.state.sleeping": RUN_STATE_WORDS_DE.sleeping,
  "chat.taskRun.state.result_ready": RUN_STATE_WORDS_DE.result_ready,
  "chat.taskRun.state.completed": RUN_STATE_WORDS_DE.completed,
  "chat.taskRun.state.aborted": RUN_STATE_WORDS_DE.aborted,
  "chat.taskRun.state.failed": RUN_STATE_WORDS_DE.failed,
  "chat.taskRun.now": "Jetzt: {step}",
  "chat.taskRun.nextCheck": "Nächste Prüfung {time}",
  "chat.taskRun.abort": "Abbrechen",
  "chat.taskRun.abort.object": "Run",
  "chat.taskRun.abort.failed": "Der Run ließ sich nicht abbrechen, versuch es erneut.",
  "chat.taskRun.unavailable": "Dieser Run lässt sich gerade nicht laden.",
  "chat.taskRun.scope": "Nachrichten bleiben innerhalb dessen, was die Aufgabe erlaubt.",
  "chat.taskRun.decidedByOthers":
    "Nur die Besitzerin der Aufgabe oder ein Administrator kann diese Freigabe erteilen.",
  "chat.taskRun.confirm.label": "Ergebnis prüfen",
  "chat.taskRun.confirm.question": "Passt das Ergebnis zum Ziel „{goal}“?",
  "chat.taskRun.confirm.notYet": "Kommt dran, sobald die Schritte davor fertig sind.",
  "chat.taskRun.summary.working": "Die Schritte vor der Ergebnisprüfung laufen noch.",
  "chat.runApproval.title": "Der Run wartet auf dein Okay",
  "chat.runApproval.task": "Aufgabe: {name}",
  "chat.runApproval.open": "Entscheidung öffnen",
  "chat.runStop.named":
    "Den Run {run} des Workflows „{name}“ abbrechen. Bereits ausgeführte Schritte werden nicht rückgängig gemacht.",
  "chat.runStop.run":
    "Den Workflow-Run {run} abbrechen. Bereits ausgeführte Schritte werden nicht rückgängig gemacht.",
  "chat.runStop.unnamed":
    "Diesen Workflow-Run abbrechen. Bereits ausgeführte Schritte werden nicht rückgängig gemacht.",
  "chat.taskAction.task.named": "die Aufgabe „{name}“",
  "chat.taskAction.task.unnamed": "diese Aufgabe",
  "chat.taskAction.run": "Jetzt einen Run für {task} in einer eigenen Unterhaltung starten.",
  "chat.taskAction.abort": "Den aktuellen Run für {task} endgültig abbrechen.",
  "chat.taskAction.pause":
    "Jetzt {task} pausieren: Es startet kein Run, und ein laufender Run schläft bis zum Fortsetzen.",
  "chat.taskAction.resume":
    "Jetzt {task} fortsetzen: Runs starten wieder, und ein Run, der die Pause verschlafen hat, arbeitet weiter.",
  "chat.taskAction.update": "Die Änderungen für {task} speichern.",
  "chat.taskAction.create":
    "Die neue Aufgabe „{name}“ speichern, die nur läuft, wenn jemand sie startet.",
  "chat.taskAction.createScheduled":
    "Die neue Aufgabe „{name}“ mit Zeitplan speichern, die erst mit deiner Dauererlaubnis alleine startet.",
};
