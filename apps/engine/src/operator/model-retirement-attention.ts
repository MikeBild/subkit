import { getConfig } from "../config/index.ts";
import type { Db } from "../db/index.ts";
import {
  envOpenAiWireApi,
  type ModelRetirement,
  modelDisplayName,
  modelRetirement,
  readAiRoleRoutes,
} from "../llm/index.ts";
import { AI_SETTINGS_HREF } from "./ai-access-attention.ts";
import type { Candidate } from "./attention-readers.ts";

interface ModelUse {
  provider: string;
  model: string;
  base_url: string | null;
}

function ownEndpoint(use: ModelUse): boolean {
  if (!use.base_url) return false;
  return use.provider !== "openai" || envOpenAiWireApi(use.base_url) !== "responses";
}

export function retiringModels(uses: readonly ModelUse[]): ModelRetirement[] {
  const found = new Map<string, ModelRetirement>();
  for (const use of uses) {
    if (ownEndpoint(use)) continue;
    const retirement = modelRetirement(use.provider, use.model);
    if (retirement) found.set(`${retirement.provider}:${retirement.model}`, retirement);
  }
  return [...found.values()].sort((a, b) => a.retires_at.localeCompare(b.retires_at));
}

export function retiringModelCandidate(
  tenantId: string,
  retirement: ModelRetirement,
  now: Date,
): Candidate {
  const retired = Date.parse(retirement.retires_at) <= now.getTime();
  return {
    source: "ai_access",
    item: {
      id: `model-retiring:${retirement.provider}:${retirement.model}`,
      class: "decide",
      severity: retired ? "urgent" : "notice",
      kind: "model",
      subject: {
        kind: "settings",
        id: tenantId,
        name: modelDisplayName(retirement.model) ?? retirement.model,
      },
      reason: "model_retiring",
      trigger: null,
      cause_class: null,
      counts: {},
      since: null,
      deadline: retirement.retires_at,
      detail: modelDisplayName(retirement.replacement) ?? retirement.replacement,
      actions: [
        { verb: "open", href: AI_SETTINGS_HREF, primary: true, permission: "identity:write" },
      ],
    },
  };
}

function settingsModelUses(tenantId: string, detected: string | null): ModelUse[] {
  const { llm } = getConfig(tenantId);
  const provider = llm.provider || detected;
  const targets: Array<[string | null | undefined, string | undefined]> = [
    [provider, llm.model],
    [llm.fallback_provider || provider, llm.fallback_model],
    [llm.summarize_provider || provider, llm.summarize_model],
    [provider, llm.suggestion_model],
  ];
  const endpoints = llm.providers as Record<string, { base_url?: unknown } | undefined>;
  return targets.flatMap(([target, model]) => {
    if (!target || !model) return [];
    const base_url = endpoints[target]?.base_url;
    return [{ provider: target, model, base_url: typeof base_url === "string" ? base_url : null }];
  });
}

export async function readRetiringModels(
  db: Db,
  tenantId: string,
  detected: string | null,
  now: Date,
): Promise<Candidate[]> {
  const routes = await readAiRoleRoutes(db, tenantId);
  const uses = routes.map((route) => ({
    provider: route.kind,
    model: route.model,
    base_url: route.base_url,
  }));
  const settings = routes.some((route) => route.role === "chat")
    ? []
    : settingsModelUses(tenantId, detected);
  return retiringModels([...uses, ...settings]).map((retirement) =>
    retiringModelCandidate(tenantId, retirement, now),
  );
}
