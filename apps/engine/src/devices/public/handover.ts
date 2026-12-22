export const HANDOVER_COMMAND_KINDS = ["browser.handover", "computer.handover"] as const;

export function isHandover(kind: string): boolean {
  return (HANDOVER_COMMAND_KINDS as readonly string[]).includes(kind);
}
