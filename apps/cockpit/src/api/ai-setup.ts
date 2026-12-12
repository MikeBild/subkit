import type { components } from "@cli-core/engine-api/openapi";
import { apiCall } from "./call";

export type AiSetup = components["schemas"]["AiSetup"];
export type AiSetupModel = AiSetup["models"][number];
export type AiSetupConnection = AiSetup["connections"][number];
export type AiSetupTarget = NonNullable<AiSetup["selection"]["primary"]>;
export type AiSelectionCheck = components["schemas"]["AiSelectionCheck"];
export type AiSelectionResult = components["schemas"]["AiSelectionResult"];
export type AiSelectionOptions = { check?: "run" | "skip"; switched_from?: string };

export function aiSetupKey(tenant: string) {
  return ["ai-setup", tenant] as const;
}

export function readAiSetup(refresh = false): Promise<AiSetup> {
  return apiCall("get", "/v1/settings/ai/setup", { query: refresh ? { refresh: "true" } : {} });
}

export function writeAiSelection(
  primary: AiSetupTarget,
  fallback: AiSetupTarget | null,
  options: AiSelectionOptions = {},
): Promise<AiSelectionResult> {
  return apiCall("put", "/v1/settings/ai/selection", { body: { primary, fallback, ...options } });
}

export function aiSelectionCheckKey(tenant: string) {
  return ["ai-setup", tenant, "check"] as const;
}

export function readAiSelectionCheck(): Promise<AiSelectionCheck> {
  return apiCall("get", "/v1/settings/ai/selection/check", {});
}

export function sameTarget(a: AiSetupTarget | null, b: AiSetupTarget | null): boolean {
  return a !== null && b !== null && a.connection_id === b.connection_id && a.model === b.model;
}
