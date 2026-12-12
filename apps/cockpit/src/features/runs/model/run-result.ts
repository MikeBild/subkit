import { type ResultPayload, ResultPayloadSchema } from "@catalog/catalog/result.ts";
import { JsonSchema } from "@catalog/protocol/schema.ts";

const PAYLOAD_KEYS = ["mime", "file", "sheets"] as const;

function declaredPayload(value: unknown): ResultPayload | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  if (!PAYLOAD_KEYS.some((key) => key in value)) return null;
  const parsed = ResultPayloadSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function runResultPayload(value: unknown): ResultPayload | null {
  if (value === null || value === undefined) return null;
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
