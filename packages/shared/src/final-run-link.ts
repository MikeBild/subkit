export const FINAL_RUN_LINK_FIELD = "final_run_link";

export const FINAL_RUN_LINK_TOOL = "final_run_card";

export const FINAL_RUN_CARD_PATH = "/cockpit/final-run";

export interface FinalRunLinkMarker {
  approval_id: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function finalRunLinkOf(input: unknown): FinalRunLinkMarker | null {
  const approval_id = record(record(input)?.[FINAL_RUN_LINK_FIELD])?.approval_id;
  return typeof approval_id === "string" && approval_id.length > 0 ? { approval_id } : null;
}

export function finalRunLinkUrl(input: unknown): string | null {
  if (!finalRunLinkOf(input)) return null;
  const url = record(input)?.approval_url;
  return typeof url === "string" && /^https?:\/\//iu.test(url) ? url : null;
}
