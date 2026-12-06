export type ChannelNoticeLocale = "de" | "en";

export type CommandStyle = "subkit" | "bare";

export interface ChannelNotices {
  help: (style: CommandStyle) => string;
  runUsage: (style: CommandStyle) => string;
  supportUsage: (style: CommandStyle) => string;
  reset: string;
  statusMore: (more: number, link: string | undefined) => string;
  cardClosed: string;
  notYours: (style: CommandStyle) => string;
  fileTooLarge: (name: string, max_mb: number) => string;
  fileFailed: (name: string) => string;
  resultFile: (name: string) => string;
  resultFileLink: (name: string, link: string) => string;
  inputRequired: string;
  committed: string;
  thinking: string;
  reviewHandoff: (url: string) => string;
  secretInChat: string;
  surfaceUnsupported: string;
  answerInvalid: (detail: string) => string;
  telegramPaired: string;
  telegramInvalidPairing: string;
}

const command = (style: CommandStyle, verb: string): string =>
  style === "subkit" ? `/subkit ${verb}` : `/${verb}`;

const en: ChannelNotices = {
  help: (style) =>
    [
      "Write to me to chat. Commands:",
      `• \`${command(style, "new")}\` starts a new conversation`,
      `• \`${command(style, "status")}\` shows what needs you`,
      `• \`${command(style, "run")} <workflow> [key=value …]\` runs a workflow`,
      `• \`${command(style, "support")} <problem>\` prepares a support request`,
      `• \`${command(style, "help")}\` shows this list`,
    ].join("\n"),
  runUsage: (style) => `Usage: \`${command(style, "run")} <workflow> [key=value …]\``,
  supportUsage: (style) => `Usage: \`${command(style, "support")} <problem>\``,
  reset: "Conversation reset. Your next message starts a new one.",
  statusMore: (more, link) => `- +${more} more${link ? ` in the Cockpit: ${link}` : ""}`,
  cardClosed: "This request is no longer open.",
  notYours: (style) =>
    `Only the person who started this request can confirm it. Type \`${command(style, "new")}\` to start your own.`,
  fileTooLarge: (name, max_mb) =>
    `“${name}” is larger than ${max_mb} MB and was not attached. Pack it as a ZIP or upload it in the Cockpit.`,
  fileFailed: (name) => `“${name}” could not be attached. Upload it in the Cockpit.`,
  resultFile: (name) => `Result file: ${name}`,
  resultFileLink: (name, link) => `Result file: ${name} (${link})`,
  inputRequired: "Input required",
  committed: "Committed.",
  thinking: "Still thinking on this…",
  reviewHandoff: (url) =>
    `Continue this review in SubKit: ${url}\nReview the exact proposal and confirm it before it becomes knowledge or a skill.`,
  secretInChat:
    "The form above asks for a secret. Enter it in the form; a chat message never carries it and was not stored.",
  surfaceUnsupported:
    "Creating or editing connectors, workflows, skills, or knowledge sources isn't available from chat. This channel is read-only: I can look things up and run your saved workflows. To set that up, use the subkit CLI or the web portal.",
  answerInvalid: (detail) => `That answer didn't pass validation: ${detail}. Please submit again.`,
  telegramPaired: "Telegram is connected to your SubKit account.",
  telegramInvalidPairing: "This pairing link is invalid or has expired.",
};

const de: ChannelNotices = {
  help: (style) =>
    [
      "Schreib mir, um zu chatten. Befehle:",
      `• \`${command(style, "new")}\` startet ein neues Gespräch`,
      `• \`${command(style, "status")}\` zeigt, was dich braucht`,
      `• \`${command(style, "run")} <workflow> [key=value …]\` startet einen Workflow`,
      `• \`${command(style, "support")} <problem>\` bereitet eine Support-Anfrage vor`,
      `• \`${command(style, "help")}\` zeigt diese Liste`,
    ].join("\n"),
  runUsage: (style) => `Aufruf: \`${command(style, "run")} <workflow> [key=value …]\``,
  supportUsage: (style) => `Aufruf: \`${command(style, "support")} <problem>\``,
  reset: "Gespräch zurückgesetzt. Deine nächste Nachricht startet ein neues.",
  statusMore: (more, link) => `- +${more} weitere${link ? ` im Cockpit: ${link}` : ""}`,
  cardClosed: "Diese Anfrage ist nicht mehr offen.",
  notYours: (style) =>
    `Nur wer die Anfrage gestartet hat, kann sie bestätigen. Mit \`${command(style, "new")}\` startest du deine eigene.`,
  fileTooLarge: (name, max_mb) =>
    `„${name}“ ist größer als ${max_mb} MB und wurde nicht angehängt. Pack die Datei als ZIP oder lade sie im Cockpit hoch.`,
  fileFailed: (name) => `„${name}“ konnte nicht angehängt werden. Lade die Datei im Cockpit hoch.`,
  resultFile: (name) => `Ergebnisdatei: ${name}`,
  resultFileLink: (name, link) => `Ergebnisdatei: ${name} (${link})`,
  inputRequired: "Eingabe nötig",
  committed: "Gespeichert.",
  thinking: "Ich denke noch darüber nach …",
  reviewHandoff: (url) =>
    `Prüf das in SubKit weiter: ${url}\nPrüf den genauen Vorschlag und bestätige ihn, bevor er zu Wissen oder einem Skill wird.`,
  secretInChat:
    "Das Formular oben fragt nach einem Geheimnis. Trag es dort ein; eine Chat-Nachricht transportiert es nie und wurde nicht gespeichert.",
  surfaceUnsupported:
    "Konnektoren, Workflows, Skills und Wissensquellen kannst du im Chat nicht anlegen oder ändern. Dieser Kanal ist schreibgeschützt: Ich kann nachschlagen und deine gespeicherten Workflows starten. Nutz dafür die subkit CLI oder das Web-Portal.",
  answerInvalid: (detail) =>
    `Die Antwort hat die Prüfung nicht bestanden: ${detail}. Schick sie bitte noch einmal.`,
  telegramPaired: "Telegram ist mit deinem SubKit-Konto verbunden.",
  telegramInvalidPairing: "Dieser Kopplungslink ist ungültig oder abgelaufen.",
};

export const CHANNEL_NOTICES = { de, en } as const satisfies Record<
  ChannelNoticeLocale,
  ChannelNotices
>;
