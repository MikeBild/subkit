import type { WorkspaceAiProvider } from "@shared/llm-providers.ts";
import { vendorModelId } from "./pricing.ts";

export interface ModelRetirement {
  readonly provider: WorkspaceAiProvider;
  readonly model: string;
  readonly retires_at: string;
  readonly replacement: string;
}

const retirement = (
  provider: WorkspaceAiProvider,
  retires_at: string,
  replacement: string,
  models: readonly string[],
): ModelRetirement[] =>
  models.map((model) => ({
    provider,
    model,
    retires_at: `${retires_at}T00:00:00.000Z`,
    replacement,
  }));

export const MODEL_RETIREMENTS: readonly ModelRetirement[] = Object.freeze([
  ...retirement("openai", "2026-10-23", "gpt-5.6-sol", ["gpt-4-turbo"]),
  ...retirement("openai", "2026-10-23", "gpt-5.6-luna", ["gpt-4.1-nano"]),
  ...retirement("openai", "2026-12-11", "gpt-6.1-terra", ["gpt-5-mini"]),
  ...retirement("openai", "2026-12-11", "gpt-6-luna", ["gpt-5-nano"]),
  ...retirement("openai", "2026-12-11", "gpt-6.2-sol", ["gpt-5", "o3"]),
  ...retirement("openai", "2027-01-14", "gpt-6-luna", [
    "gpt-4o",
    "gpt-4o-mini",
    "gpt-4.1",
    "gpt-4.1-mini",
  ]),
  ...retirement("openai", "2027-04-01", "gpt-6-luna", ["gpt-5.4-nano"]),
  ...retirement("openai", "2027-04-01", "gpt-6.2-sol", ["gpt-5.1"]),
  ...retirement("gemini", "2026-12-01", "gemini-3.5-flash-lite", ["gemini-2.5-flash"]),
  ...retirement("gemini", "2026-12-01", "gemini-3.8-flash", ["gemini-2.5-pro"]),
  ...retirement("anthropic", "2026-11-30", "claude-sonnet-5-6", ["claude-sonnet-4-5"]),
]);

export function modelRetirement(provider: string, model: string): ModelRetirement | null {
  const id = vendorModelId(model);
  return MODEL_RETIREMENTS.find((r) => r.provider === provider && r.model === id) ?? null;
}
