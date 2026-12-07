export const RETIRED_GERMAN = [
  /Reparatur/,
  /reparier/i,
  /Live-Test/,
  /Live-Lauf/,
  /Entwicklungstest/,
  /Testlauf/,
  /Ausführungsrecht/,
  /Ausführungsfreigabe/,
  /in Betrieb/i,
  /(^|[^a-zäöüß])gespeicherte Änderung/i,
  /vorbereitete Version/i,
  /Zugriff freigeben/,
  /Ausweich/,
  /(?<!Client-)\bSecret\b/,
  /\bAdmin\b/,
];

export const RETIRED_ENGLISH = [
  /\brepair/i,
  /live test/i,
  /development test/i,
  /execution authority/i,
  /execution approval/i,
  /into service/i,
  /(^|[^a-z])saved change/i,
];
