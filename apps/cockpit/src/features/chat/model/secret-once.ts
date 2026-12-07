export interface SecretOnce {
  readonly id: string;
  readonly label: string;
  readonly value: string;
}

const VISIBLE_PREFIX = 12;

export function secretOnceOf(event: { type: string; [key: string]: unknown }): SecretOnce | null {
  if (event.type !== "data_part" || event.data_type !== "secret_once") return null;
  const payload = event.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const { id, label, value } = payload as Record<string, unknown>;
  if (typeof id !== "string" || typeof label !== "string" || typeof value !== "string") return null;
  if (!value) return null;
  return { id, label, value };
}

export function maskedSecret(value: string): string {
  return `${value.slice(0, VISIBLE_PREFIX)}••••`;
}

export function withSecret(current: readonly SecretOnce[], next: SecretOnce): SecretOnce[] {
  return current.some((secret) => secret.id === next.id) ? [...current] : [...current, next];
}
