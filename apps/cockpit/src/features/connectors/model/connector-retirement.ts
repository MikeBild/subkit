const WARNING_MS = 30 * 24 * 60 * 60 * 1000;

export interface RetirementInput {
  health_state?: string | null;
  health_error_code?: string | null;
  sunset_at?: string | null;
}

export interface Retirement {
  kind: "retiring" | "gone";
  urgent: boolean;
}

export function connectorRetirement(record: RetirementInput, now: Date): Retirement | null {
  if (record.health_state !== "needs_update") return null;
  if (record.health_error_code !== "endpoint_deprecated") return { kind: "gone", urgent: true };
  const sunset = record.sunset_at ? Date.parse(record.sunset_at) : Number.NaN;
  if (Number.isNaN(sunset)) return { kind: "retiring", urgent: false };
  const remaining = sunset - now.getTime();
  if (remaining <= 0) return { kind: "gone", urgent: true };
  return { kind: "retiring", urgent: remaining <= WARNING_MS };
}
