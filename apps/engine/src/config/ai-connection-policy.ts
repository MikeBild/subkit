import {
  AI_PROVIDER_PRESETS,
  type AiConnectionKind,
  AiProviderPresetSchema,
  aiConnectionPreset,
} from "@shared/llm-providers.ts";
import { z } from "zod";

const pattern = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        (!value.includes("*") || (value.endsWith("/*") && value.indexOf("*") === value.length - 1))
      );
    } catch {
      return false;
    }
  }, "Use a server URL, optionally ending in /* for a path prefix.");

export const AiConnectionPolicy = z
  .object({
    gateway_id: z.uuid().optional(),
    allowlist: z
      .array(
        z.union([
          z
            .object({
              catalog_id: AiProviderPresetSchema.shape.id.refine((id) =>
                AI_PROVIDER_PRESETS.some((entry) => entry.id === id),
              ),
            })
            .strict(),
          z.object({ group: AiProviderPresetSchema.shape.group }).strict(),
          z.object({ region: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,62}$/) }).strict(),
          z.object({ url: pattern }).strict(),
        ]),
      )
      .max(128)
      .optional(),
  })
  .strict();

export function connectionPolicyRefusal(
  policy: z.infer<typeof AiConnectionPolicy>,
  row: { id: string; kind: AiConnectionKind; base_url: string | null; region: string | null },
): string | null {
  if (policy.gateway_id && policy.gateway_id !== row.id)
    return "This workspace requires its designated AI gateway.";
  if (policy.allowlist === undefined) return null;
  const normalized = (url: string) => new URL(url).href.replace(/\/+$/, "");
  const base =
    row.base_url ?? AI_PROVIDER_PRESETS.find((entry) => entry.id === row.kind)?.defaultBaseUrl;
  const address = base ? normalized(base) : null;
  const preset = aiConnectionPreset(row.kind, row.base_url);
  const allowed = policy.allowlist.some((rule) => {
    if ("catalog_id" in rule) return preset?.id === rule.catalog_id;
    if ("group" in rule) return (preset?.group ?? "custom") === rule.group;
    if ("region" in rule) return row.region === rule.region;
    if (!address) return false;
    if (rule.url.endsWith("/*")) {
      const prefix = normalized(rule.url.slice(0, -2));
      return address === prefix || address.startsWith(prefix + "/");
    }
    return address === normalized(rule.url);
  });
  return allowed ? null : "This AI connection is outside the workspace allowlist.";
}
