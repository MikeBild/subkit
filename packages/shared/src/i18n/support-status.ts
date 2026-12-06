export type RemoteSupportStatus = "sent" | "in_progress" | "answered";

export const SUPPORT_STATUS_LABELS = {
  received: "sent",
  Eingegangen: "sent",
  triaged: "in_progress",
  "In Prüfung": "in_progress",
  in_progress: "in_progress",
  "In Bearbeitung": "in_progress",
  resolved: "answered",
  Gelöst: "answered",
  wont_fix: "answered",
  Abgeschlossen: "answered",
  withdrawn: "answered",
  Zurückgezogen: "answered",
} as const satisfies Record<string, RemoteSupportStatus>;

export function remoteSupportStatus(status: unknown): RemoteSupportStatus {
  if (typeof status !== "string") return "sent";
  return Object.hasOwn(SUPPORT_STATUS_LABELS, status)
    ? SUPPORT_STATUS_LABELS[status as keyof typeof SUPPORT_STATUS_LABELS]
    : "in_progress";
}
