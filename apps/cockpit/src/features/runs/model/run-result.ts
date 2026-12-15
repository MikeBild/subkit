import { type ResultPayload, ResultPayloadSchema } from "@catalog/catalog/result.ts";
import { JsonSchema } from "@catalog/protocol/schema.ts";

const PAYLOAD_KEYS = ["mime", "file", "sheets"] as const;

function declaredPayload(value: unknown): ResultPayload | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  if (!PAYLOAD_KEYS.some((key) => key in value)) return null;
  const parsed = ResultPayloadSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function envelope(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.$sensitive === true && typeof record.ciphertext === "string";
}

export function isSealedResult(value: unknown): boolean {
  if (typeof value !== "string") return envelope(value);
  const text = value.trim();
  if (!text.startsWith("{")) return false;
  try {
    return envelope(JSON.parse(text));
  } catch {
    return false;
  }
}

export function runResultPayload(value: unknown): ResultPayload | null {
  if (value === null || value === undefined) return null;
  if (isSealedResult(value)) return null;
  if (typeof value === "string") {
    const text = value.trim();
    if (text === "" || text === "null" || text === "undefined") return null;
    try {
      return runResultPayload(JSON.parse(text)) ?? { data: value };
    } catch {
      return { data: value };
    }
  }
  const declared = declaredPayload(value);
  if (declared) return declared;
  const json = JsonSchema.safeParse(value);
  return json.success ? { data: json.data } : null;
}
