import type { LanguageModelV4, LanguageModelV4CallOptions } from "@ai-sdk/provider";
import { type LanguageModel, type ToolSet, wrapLanguageModel } from "ai";

type CallParams = Pick<LanguageModelV4CallOptions, "tools" | "toolChoice">;

export function withoutOffered<T extends CallParams>(params: T, names: ReadonlySet<string>): T {
  if (!params.tools) return params;
  const tools = params.tools.filter((tool) => !names.has(tool.name));
  if (tools.length > 0) return { ...params, tools };
  const { tools: _tools, toolChoice: _toolChoice, ...rest } = params;
  return rest as T;
}

function hideFromModel(model: LanguageModel, names: ReadonlySet<string>): LanguageModel {
  if (typeof model === "string") return model;
  return wrapLanguageModel({
    model: model as LanguageModelV4,
    middleware: {
      specificationVersion: "v4",
      transformParams: async ({ params }) => withoutOffered(params, names),
    },
  });
}

interface PreparedStep {
  activeTools?: string[];
  model?: LanguageModel;
}

export interface AnsweredTools {
  model: LanguageModel;
  tools: ToolSet;
  prepared<T extends PreparedStep>(step: T): T;
}

export function answerUnoffered(
  model: LanguageModel,
  offered: ToolSet,
  unoffered: ToolSet,
): AnsweredTools {
  const names = new Set(Object.keys(unoffered));
  if (names.size === 0) return { model, tools: offered, prepared: (step) => step };
  const tools: ToolSet = { ...offered, ...unoffered };
  return {
    model: hideFromModel(model, names),
    tools,
    prepared(step) {
      Object.assign(tools, offered, unoffered);
      return {
        ...step,
        ...(step.activeTools ? { activeTools: [...step.activeTools, ...names] } : {}),
        ...(step.model ? { model: hideFromModel(step.model, names) } : {}),
      };
    },
  };
}
