export const RECURRING_WORDS_DE = [
  "täglich",
  "wöchentlich",
  "monatlich",
  "stündlich",
  "werktags",
] as const;

export const WATCH_WORDS_DE = [
  "beobachte",
  "überwache",
  "benachrichtige\\s+mich",
  "informiere?\\s+mich",
  "schicke?\\s+mir",
  "sende\\s+mir",
] as const;

export const FIRST_TURN_REQUESTS_DE = {
  githubIssues: "Zeig mir jeden Montag die offenen Issues von skorfmann/durableflow",
  gmailInvoices: "Leg mir täglich die Rechnungen aus Gmail in Google Drive ab",
  dailyAgent: "Leg mir eine Aufgabe an, die mir jeden Morgen die offenen Rechnungen zusammenfasst",
  dailyAgentReply: "Die Aufgabe ist angelegt, sie startet jeden Morgen um 7 Uhr.",
} as const;
