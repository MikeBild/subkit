import { readableModelName } from "@shared/ai-setup.ts";
import type { Bootstrap } from "@/api/client";

export type ChatModel = NonNullable<NonNullable<Bootstrap["ai_access"]>["chat_models"]>[number];

export interface ChatModelChoice {
  model: string;
  name: string;
  standard: boolean;
  unchecked: boolean;
  failed: boolean;
}

export interface ChatModelSelection {
  current: ChatModelChoice | null;
  choices: ChatModelChoice[];
  pickable: boolean;
}

function choiceOf(model: ChatModel, index: number): ChatModelChoice {
  return {
    model: model.model,
    name: model.name,
    standard: index === 0,
    unchecked: model.checked === null,
    failed: model.checked === false,
  };
}

export function chatModelSelection(
  models: readonly ChatModel[] | undefined,
  stored: string | null,
): ChatModelSelection {
  const choices = (models ?? []).map(choiceOf);
  if (choices.length === 0)
    return {
      current: stored
        ? {
            model: stored,
            name: readableModelName(stored),
            standard: true,
            unchecked: false,
            failed: false,
          }
        : null,
      choices,
      pickable: false,
    };
  const current = choices.find((choice) => choice.model === stored) ?? choices[0] ?? null;
  const usable = choices.filter((choice) => !choice.failed);
  return { current, choices, pickable: usable.length > 1 };
}
