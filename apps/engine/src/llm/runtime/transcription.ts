import { createAzure } from "@ai-sdk/azure";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { OPENAI_DEFAULT_BASE_URL } from "@shared/llm-providers.ts";
import { type TranscriptionModel, transcribe } from "ai";
import { connectionPolicyRefusal, getConfig } from "../../config/index.ts";
import type { Executor } from "../../db/index.ts";
import { checkAndDecrement } from "../accounting/budget.ts";
import {
  recordingFetch,
  type TranscriptionAttempt,
  TranscriptionDispatchError,
} from "../core/transcription-failure.ts";
import { LlmError } from "../errors.ts";
import { readAiConnectionForRuntime } from "../persistence/connections.ts";
import { readAiRoleRoutes } from "../persistence/role-routes.ts";
import { connectionModel } from "./connection-model.ts";
import { modelKeyOwner, readLlmSetting } from "./model-init.ts";
import { assertOperatorKeyAllowed } from "./operator-key-guard.ts";
import { fetchWithResponseTimeout, type ResponseFetch } from "./response-timeout.ts";

export type TranscriptionProviderId = "openai" | "azure" | "gemini";

export const DEFAULT_TRANSCRIPTION_MODEL: Record<TranscriptionProviderId, string> = {
  openai: "gpt-4o-mini-transcribe",
  azure: "gpt-4o-mini-transcribe",
  gemini: "gemini-3.5-transcribe",
};

export async function transcriptionAssignment(tenantId: string, db: Executor) {
  const policy = getConfig(tenantId).llm.connection_policy;
  const rows = await readAiRoleRoutes(db, tenantId, "transcription");
  if (!rows.length && policy.allowlist === undefined && !policy.gateway_id) return undefined;
  for (const row of rows) {
    if (connectionPolicyRefusal(policy, { ...row, id: row.connection_id })) continue;
    const provider =
      row.kind === "openai_compatible" || row.kind === "openai"
        ? ("openai" as const)
        : row.kind === "gemini"
          ? ("gemini" as const)
          : null;
    if (provider) return { provider, id: row.connection_id, model: row.model };
  }
  return null;
}

export interface TranscribeAudioRequest {
  readonly provider: TranscriptionProviderId;
  readonly db?: Executor | undefined;
  readonly connectionId?: string | undefined;
  readonly tenantId: string;
  readonly audio: Uint8Array;
  readonly model?: string | undefined;
  readonly language?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface TranscribedAudio {
  readonly text: string;
  readonly model: string;
  readonly audio_seconds: number | undefined;
}

export type TranscriptionKeyOwner = "workspace" | "operator";

function hasCredentials(provider: TranscriptionProviderId, tenantId: string): boolean {
  if (provider === "openai")
    return (
      Boolean(readLlmSetting("OPENAI_API_KEY", tenantId)) &&
      !readLlmSetting("OPENAI_BASE_URL", tenantId)
    );
  if (provider === "azure")
    return (
      Boolean(readLlmSetting("AZURE_API_KEY", tenantId)) &&
      Boolean(
        readLlmSetting("AZURE_RESOURCE_NAME", tenantId) ||
          readLlmSetting("AZURE_BASE_URL", tenantId),
      )
    );
  return Boolean(readLlmSetting("GEMINI_API_KEY", tenantId));
}

export async function transcriptionKeyOwner(
  provider: TranscriptionProviderId,
  tenantId: string,
  exec?: Executor,
): Promise<TranscriptionKeyOwner | null> {
  if (!hasCredentials(provider, tenantId)) return null;
  if (modelKeyOwner(provider, tenantId) === "workspace") return "workspace";
  try {
    await assertOperatorKeyAllowed(tenantId, exec);
    return "operator";
  } catch (error) {
    if (error instanceof LlmError) return null;
    throw error;
  }
}

export async function transcriptionSpendAllows(
  tenantId: string,
  exec?: Executor,
): Promise<boolean> {
  return (await checkAndDecrement(tenantId, 0, exec)).ok;
}

export const transcriptionModelName = (
  provider: TranscriptionProviderId,
  model: string | undefined,
): string => `${provider}/${model || DEFAULT_TRANSCRIPTION_MODEL[provider]}`;

function keyedOptions(
  setting: string,
  tenantId: string,
  fetch: ResponseFetch,
  baseUrlSetting?: string,
): Record<string, unknown> {
  const options: Record<string, unknown> = { apiKey: readLlmSetting(setting, tenantId), fetch };
  const baseURL = baseUrlSetting ? readLlmSetting(baseUrlSetting, tenantId) : undefined;
  if (baseURL) options.baseURL = baseURL;
  return options;
}

function azureOptions(tenantId: string, fetch: ResponseFetch): Record<string, unknown> {
  const options = keyedOptions("AZURE_API_KEY", tenantId, fetch, "AZURE_BASE_URL");
  const resourceName = readLlmSetting("AZURE_RESOURCE_NAME", tenantId);
  const apiVersion = readLlmSetting("AZURE_API_VERSION", tenantId);
  if (resourceName) options.resourceName = resourceName;
  if (apiVersion) options.apiVersion = apiVersion;
  return options;
}

function transcriptionModel(
  provider: TranscriptionProviderId,
  tenantId: string,
  modelId: string,
  fetch: ResponseFetch,
): TranscriptionModel {
  if (provider === "openai")
    return createOpenAI({
      ...keyedOptions("OPENAI_API_KEY", tenantId, fetch),
      baseURL: OPENAI_DEFAULT_BASE_URL,
    }).transcription(modelId);
  if (provider === "azure")
    return createAzure(azureOptions(tenantId, fetch)).transcription(modelId);
  return createGoogleGenerativeAI(
    keyedOptions("GEMINI_API_KEY", tenantId, fetch, "GEMINI_BASE_URL"),
  ).transcription(modelId);
}

export async function transcribeAudio(
  request: TranscribeAudioRequest,
  base: ResponseFetch = globalThis.fetch,
): Promise<TranscribedAudio> {
  const modelId = request.model || DEFAULT_TRANSCRIPTION_MODEL[request.provider];
  const attempts: TranscriptionAttempt[] = [];
  const fetch = fetchWithResponseTimeout(undefined, recordingFetch(attempts, base));
  try {
    let model: TranscriptionModel;
    if (request.connectionId && request.db) {
      const assignment = await transcriptionAssignment(request.tenantId, request.db);
      if (
        !assignment ||
        assignment.id !== request.connectionId ||
        assignment.model !== modelId ||
        assignment.provider !== request.provider
      )
        throw new Error("The assigned speech connection changed.");
      const connection = await readAiConnectionForRuntime(
        request.db,
        request.tenantId,
        assignment.id,
      );
      const named =
        connection &&
        connectionModel(request.db, request.tenantId, connection, modelId)?.transcription;
      if (!named) throw new Error("The assigned AI connection does not support transcription.");
      model = named;
    } else {
      const policy = getConfig(request.tenantId).llm.connection_policy;
      if (request.connectionId || policy.gateway_id || policy.allowlist !== undefined)
        throw new Error("This workspace requires an allowed speech connection.");
      model = transcriptionModel(request.provider, request.tenantId, modelId, fetch);
    }
    const result = await transcribe({
      model,
      audio: request.audio,
      maxRetries: 0,
      ...(request.language && request.provider !== "gemini"
        ? { providerOptions: { [request.provider]: { language: request.language } } }
        : {}),
      ...(request.signal ? { abortSignal: request.signal } : {}),
    });
    return { text: result.text, model: modelId, audio_seconds: result.durationInSeconds };
  } catch (error) {
    throw new TranscriptionDispatchError(error, attempts);
  }
}
