import { isEngineError } from "@cli-core/errors.ts";
import type { EngineClient } from "../engine-client.ts";
import type { SubkitBootstrapWireResponse } from "./bootstrap.ts";

type AiAccess = NonNullable<SubkitBootstrapWireResponse["ai_access"]>;
export type ChatModel = NonNullable<AiAccess["chat_models"]>[number];

export interface WorkspaceChatModels {
  models: readonly ChatModel[];
  standard: string | null;
}

export const CHAT_MODEL_NOT_CONFIGURED = "conversation_model_not_configured";

export async function workspaceChatModels(client: EngineClient): Promise<WorkspaceChatModels> {
  const access = (await client.subkitBootstrap()).ai_access;
  return { models: access?.chat_models ?? [], standard: access?.model ?? null };
}

export function findChatModel(models: readonly ChatModel[], input: string): ChatModel | undefined {
  const wanted = input.trim().toLowerCase();
  return models.find(
    (model) => model.model.toLowerCase() === wanted || model.name.toLowerCase() === wanted,
  );
}

function checkNote(model: ChatModel): string {
  if (model.checked === true) return "checked";
  if (model.checked === false) return "check failed";
  return "not checked yet";
}

export function chatModelLines(choice: WorkspaceChatModels, current: string | null): string[] {
  if (choice.models.length === 0)
    return [
      choice.standard
        ? `This workspace has one chat model: ${choice.standard}.`
        : "This workspace has no chat model yet.",
      "Assign more chat models under Settings → AI & models.",
    ];
  const active = current ?? choice.models[0]?.model ?? null;
  return [
    ...choice.models.map((model, index) => {
      const marker = model.model === active ? "›" : " ";
      const standard = index === 0 ? " · standard" : "";
      return `${marker} ${model.name}  ${model.model} · ${model.provider} · ${checkNote(model)}${standard}`;
    }),
    "",
    "Switch with /model <name or id>. The other chat models stay fallbacks.",
  ];
}

export function chatModelRefusal(error: unknown, model: string): string | null {
  if (!isEngineError(error) || error.code !== CHAT_MODEL_NOT_CONFIGURED) return null;
  return `${model} is not a chat model of this workspace. /model lists the choices.`;
}

const offered = new WeakMap<EngineClient, Promise<WorkspaceChatModels>>();

export async function offeredChatModel(
  client: EngineClient,
  preferred: string | null | undefined,
): Promise<string | undefined> {
  if (!preferred) return undefined;
  let pending = offered.get(client);
  if (!pending) {
    pending = workspaceChatModels(client).catch(() => ({ models: [], standard: null }));
    offered.set(client, pending);
  }
  const choice = await pending;
  const match = findChatModel(choice.models, preferred);
  if (match) return match.model;
  return choice.models.length === 0 && choice.standard === preferred ? preferred : undefined;
}

export async function chatModelOption(
  client: EngineClient,
  preferred: string | null | undefined,
): Promise<{ model?: string }> {
  const model = await offeredChatModel(client, preferred);
  return model ? { model } : {};
}
