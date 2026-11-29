import { z } from "zod";

const placeholders = ["workspace", "run_id", "workflow", "user", "cost_center"] as const;
type Placeholder = (typeof placeholders)[number];
const token = new RegExp(`\\{(${placeholders.join("|")})\\}`, "g");
const protectedHeader =
  /^(?:accept(?:-.*)?|authorization|proxy-.*|host|cookie|set-cookie|content-.*|connection|transfer-encoding|upgrade|expect|te|trailer|forwarded|via|origin|referer|sec-.*|x-forwarded-.*|x-api-key|x-goog-api-key|anthropic-.*)$/i;
const name = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9-]{0,79}$/)
  .refine((v) => !protectedHeader.test(v));
const template = z
  .string()
  .max(512)
  .regex(/^[\x20-\x7e]*$/)
  .refine((s) => !/[{}]/.test(s.replace(token, "")));
export const GatewayHeaders = z.record(
  z.uuid(),
  z.record(name, template).refine((fields) => Object.keys(fields).length <= 24),
);

export function applyGatewayHeaders(
  headers: Headers,
  fields: Readonly<Record<string, string>>,
  values: Record<Placeholder, string | undefined>,
): void {
  for (const [key, format] of Object.entries(fields)) {
    const unresolved = [...format.matchAll(token)].some((m) => !values[m[1] as Placeholder]);
    if (!unresolved)
      headers.set(
        key,
        format.replace(token, (_, key: Placeholder) => values[key] ?? ""),
      );
  }
}
