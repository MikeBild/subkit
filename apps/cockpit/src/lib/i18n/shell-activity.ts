export const shellActivityEn = {
  "shellActivity.running.one": "{count} running",
  "shellActivity.running.other": "{count} running",
  "shellActivity.waiting.one": "{count} waiting for you",
  "shellActivity.waiting.other": "{count} waiting for you",
  "shellActivity.title": "Running now",
  "shellActivity.kind.workflow": "Workflow",
  "shellActivity.kind.task": "Task",
  "shellActivity.unnamed": "Untitled",
  "shellActivity.quoted": "“{name}”",
  "shellActivity.open": "Open {name}",
  "shellActivity.attentionOnly": "Everything waiting for you is on the overview.",
  "shellActivity.overview": "Open overview",
} as const;

export const shellActivityDe: Record<keyof typeof shellActivityEn, string> = {
  "shellActivity.running.one": "{count} läuft",
  "shellActivity.running.other": "{count} laufen",
  "shellActivity.waiting.one": "{count} wartet auf dich",
  "shellActivity.waiting.other": "{count} warten auf dich",
  "shellActivity.title": "Läuft gerade",
  "shellActivity.kind.workflow": "Workflow",
  "shellActivity.kind.task": "Aufgabe",
  "shellActivity.quoted": "„{name}“",
  "shellActivity.unnamed": "Ohne Namen",
  "shellActivity.open": "{name} öffnen",
  "shellActivity.attentionOnly": "Alles, was auf dich wartet, steht in der Übersicht.",
  "shellActivity.overview": "Übersicht öffnen",
};
