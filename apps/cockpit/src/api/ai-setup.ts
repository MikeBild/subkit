import type { components } from "@cli-core/engine-api/openapi";
import { apiCall } from "./call";

export type AiSetup = components["schemas"]["AiSetup"];
export type AiSetupModel = AiSetup["models"][number];
export type AiSetupConnection = AiSetup["connections"][number];
export type AiSetupTarget = NonNullable<AiSetup["selection"]["primary"]>;

export function aiSetupKey(tenant: string) {
  return ["ai-setup", tenant] as const;
}

export function readAiSetup(refresh = false): Promise<AiSetup> {
  return apiCall("get", "/v1/settings/ai/setup", { query: refresh ? { refresh: "true" } : {} });
}

export function writeAiSelection(
  primary: AiSetupTarget,
  fallback: AiSetupTarget | null,
): Promise<AiSetup> {
  return apiCall("put", "/v1/settings/ai/selection", { body: { primary, fallback } });
}

export function sameTarget(a: AiSetupTarget | null, b: AiSetupTarget | null): boolean {
  return a !== null && b !== null && a.connection_id === b.connection_id && a.model === b.model;
}
