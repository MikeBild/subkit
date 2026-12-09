import { AsyncLocalStorage } from "node:async_hooks";
import type { AiConnectionKind } from "@shared/llm-providers.ts";
import { currentDeploymentMode, type DeploymentMode, getConfig } from "../config/index.ts";

const namedConnection = new AsyncLocalStorage<{ tenantId: string; checked: boolean }>();

export function withNamedConnectionTrust<T>(
  tenantId: string,
  kind: AiConnectionKind,
  baseUrl: string | null,
  run: () => T,
): T {
  return namedConnection.run(
    { tenantId, checked: CHECKED_CLOUD_PROVIDERS.has(kind) && !baseUrl },
    run,
  );
}

export function namedConnectionChecked(tenantId: string): boolean | undefined {
  const active = namedConnection.getStore();
  return active?.tenantId === tenantId ? active.checked : undefined;
}

const CHECKED_CLOUD_PROVIDERS = new Set([
  "anthropic",
  "openai",
  "gemini",
  "azure",
  "bedrock",
  "vertex",
  "ai_gateway",
]);

export interface ModelTrustInput {
  provider: string | null;
  providers: object;
}

export function writesModelChecked(mode: DeploymentMode, llm: ModelTrustInput): boolean {
  if (mode !== "local_workspace") return true;
  if (!llm.provider || !CHECKED_CLOUD_PROVIDERS.has(llm.provider)) return false;
  const settings: unknown = (llm.providers as Record<string, unknown>)[llm.provider];
  const baseUrl =
    settings && typeof settings === "object" && "base_url" in settings ? settings.base_url : "";
  return typeof baseUrl !== "string" || baseUrl.trim() === "";
}

export function modelUnchecked(tenantId: string): boolean {
  const mode = currentDeploymentMode();
  if (mode !== "local_workspace") return false;
  const checked = namedConnectionChecked(tenantId);
  if (checked !== undefined) return !checked;
  try {
    return !writesModelChecked(mode, getConfig(tenantId).llm);
  } catch {
    return true;
  }
}
