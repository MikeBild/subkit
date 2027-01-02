import { ApiError } from "@/api/client";
import type { TranslationKey } from "@/lib/i18n";

const SAVE_REFUSAL = new Map<string, TranslationKey>([
  ["not_found", "aiSetup.refusal.deleted"],
  ["ai_connection_name_taken", "aiSetup.refusal.nameTaken"],
  ["ai_connection_workspace_credential", "aiSetup.refusal.workspaceKey"],
  ["ai_connection_key_required", "aiSetup.refusal.keyRequired"],
  ["ai_connection_key_unverified", "aiSetup.refusal.keyUnverified"],
  ["ai_connection_model_selection_required", "aiSetup.refusal.chooseModel"],
  ["ai_connection_tls_required", "aiSetup.refusal.certificates"],
  ["ai_connection_url_refused", "aiSetup.refusal.urlRefused"],
  ["ai_connection_url_required", "aiSetup.refusal.urlRequired"],
]);

const REMOVE_REFUSAL = new Map<string, TranslationKey>([
  ["not_found", "aiSetup.refusal.deleted"],
  ["ai_connection_in_use", "aiSetup.refusal.inUse"],
]);

const codeOf = (error: unknown) => (error instanceof ApiError ? (error.code ?? "") : "");

export function connectionModelSelection(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== "ai_connection_model_selection_required")
    return null;
  const models = Array.isArray(error.details?.models)
    ? error.details.models.filter((model): model is string => typeof model === "string")
    : [];
  return { models, manual: error.details?.manual_model === true };
}

export function connectionSaveRefusal(error: unknown): TranslationKey {
  if (connectionModelSelection(error)?.manual) return "aiSetup.refusal.enterModel";
  return SAVE_REFUSAL.get(codeOf(error)) ?? "settings.aiConnectionSaveFailed";
}

export function connectionRemoveRefusal(error: unknown): TranslationKey {
  return REMOVE_REFUSAL.get(codeOf(error)) ?? "aiSetup.model.saveFailed";
}
