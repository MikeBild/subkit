export type HandoverPageState = "closed" | "opening" | "open" | "ended" | "offline" | "failed";

export const LOCAL_PAGE_WAIT_MS = 6_000;
export const RELOAD_NOTE_AFTER_MS = 15 * 60_000;

export function handoverPageProblem(error: unknown): HandoverPageState {
  return (error as { code?: unknown } | null)?.code === "device_offline" ? "offline" : "failed";
}

export function handoverPageAfterEnd(shown: boolean): HandoverPageState {
  return shown ? "ended" : "failed";
}

export function pageMayReload(askedAt: string | null, now: number): boolean {
  const asked = askedAt === null ? Number.NaN : Date.parse(askedAt);
  return Number.isFinite(asked) && now - asked >= RELOAD_NOTE_AFTER_MS;
}
