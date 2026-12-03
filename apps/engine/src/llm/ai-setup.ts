import {
  type AiSetupConnectionState,
  type AiSetupNextStep,
  readableModelName,
  roundedReplyCost,
  typicalReplyCost,
} from "@shared/ai-setup.ts";
import {
  type AiConnectionKind,
  type AiModelRole,
  aiConnectionPreset,
} from "@shared/llm-providers.ts";
import { getConfig } from "../config/index.ts";
import type { Executor } from "../db/index.ts";
import { now } from "../utils/index.ts";
import {
  catalogModelProvider,
  MODEL_BADGE_OUTPUT_PRICE,
  RECOMMENDED_MODELS,
} from "./model-catalog-view.ts";
import { isChatModelId, withoutDatedDuplicates } from "./model-kind.ts";
import { modelDisplayName } from "./model-names.ts";
import { effectiveModelPrices, MODEL_PRICE_CATALOG_CURRENCY } from "./model-price-catalog.ts";
import {
  type ConnectionActor,
  listAiConnections,
  readAiConnectionForRuntime,
} from "./persistence/connections.ts";
import { readAiRoleRoutes, replaceAiRoleRoute } from "./persistence/role-routes.ts";
import { findModelPrice, vendorModelId } from "./pricing.ts";
import { fetchConnectionModelCatalog } from "./runtime/connection-model-catalog.ts";
import { connectionQuote } from "./runtime/connection-pricing.ts";

export const AI_SETUP_CACHE_MS = 10 * 60 * 1000;
const LIST_TIMEOUT_MS = 8_000;
const SELECTION_ROLE: AiModelRole = "chat";
const OVERRIDE_ROLES: readonly AiModelRole[] = ["authoring", "background", "judge", "summarize"];

export interface AiSetupConnection {
  id: string;
  name: string;
  kind: AiConnectionKind;
  label: string;
  has_key: boolean;
  status: AiSetupConnectionState;
}

export interface AiSetupPrice {
  input_per_mtok: number;
  output_per_mtok: number;
  currency: string;
  source: string;
}

export interface AiSetupModel {
  connection_id: string;
  model: string;
  name: string;
  recommended: boolean;
  economical: boolean;
  capable: boolean;
  price: AiSetupPrice | null;
  typical_reply_cost: number | null;
}

export interface AiSetupTarget {
  connection_id: string;
  model: string;
}

export interface AiSetupView {
  connections: AiSetupConnection[];
  models: AiSetupModel[];
  selection: {
    primary: AiSetupTarget | null;
    fallback: AiSetupTarget | null;
    role_overrides: AiModelRole[];
  };
  next_step: AiSetupNextStep;
}

type ListResult = { status: AiSetupConnectionState; models: string[] };
const cache = new Map<string, { at: number; result: ListResult }>();

export function clearAiSetupCache(tenantId?: string): void {
  if (!tenantId) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) if (key.startsWith(`${tenantId}:`)) cache.delete(key);
}

export interface AiSetupOptions {
  fetchImpl?: typeof fetch;
  refresh?: boolean;
}

async function listModels(
  db: Executor,
  tenantId: string,
  id: string,
  stamp: string,
  options: AiSetupOptions,
): Promise<ListResult> {
  const key = `${tenantId}:${id}:${stamp}`;
  const hit = cache.get(key);
  const at = now();
  if (!options.refresh && hit && at - hit.at < AI_SETUP_CACHE_MS) return hit.result;
  const result = await fetchList(db, tenantId, id, options.fetchImpl);
  if (result.status === "ok" || result.status === "unsupported" || result.status === "key_rejected")
    cache.set(key, { at, result });
  return result;
}

async function fetchList(
  db: Executor,
  tenantId: string,
  id: string,
  fetchImpl?: typeof fetch,
): Promise<ListResult> {
  const connection = await readAiConnectionForRuntime(db, tenantId, id);
  if (!connection) return { status: "unreachable", models: [] };
  if (connection.policyRefusal) return { status: "policy_refused", models: [] };
  const timed: typeof fetch = Object.assign(
    (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
      (fetchImpl ?? fetch)(input, {
        ...init,
        signal: init?.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(LIST_TIMEOUT_MS)])
          : AbortSignal.timeout(LIST_TIMEOUT_MS),
      }),
    { preconnect: () => {} },
  );
  const result = await fetchConnectionModelCatalog(
    db,
    tenantId,
    connection,
    undefined,
    timed,
  ).catch(() => ({ status: "unreachable" as const }));
  if (result.status === "ok") return { status: "ok", models: result.models };
  if (result.status === "unsupported" || result.status === "key_rejected")
    return { status: result.status, models: [] };
  if (result.status === "policy_refused") return { status: "policy_refused", models: [] };
  return { status: "unreachable", models: [] };
}

function priceFor(
  tenantId: string,
  model: string,
  connection: { kind: AiConnectionKind; base_url: string | null; preset_id?: string | null },
): AiSetupPrice | null {
  const quote = connectionQuote(
    tenantId,
    model,
    { kind: connection.kind, baseUrl: connection.base_url, key: null },
    null,
  );
  if (!quote) return gatewayEstimate(tenantId, model, connection);
  if (quote.requestFee > 0) return null;
  return {
    input_per_mtok: quote.rate.input_per_mtok,
    output_per_mtok: quote.rate.output_per_mtok,
    currency: quote.currency,
    source: quote.rate.price_source ?? "catalog",
  };
}

function gatewayEstimate(
  tenantId: string,
  model: string,
  connection: { kind: AiConnectionKind; base_url: string | null; preset_id?: string | null },
): AiSetupPrice | null {
  const gateway =
    connection.kind === "ai_gateway" ||
    aiConnectionPreset(connection.kind, connection.base_url, connection.preset_id ?? null)
      ?.group === "gateway";
  if (!gateway) return null;
  const tokens = getConfig(tenantId).tokens;
  const found = findModelPrice(vendorModelId(model), effectiveModelPrices(tokens));
  if (!found) return null;
  return {
    input_per_mtok: found.rate.input_per_mtok,
    output_per_mtok: found.rate.output_per_mtok,
    currency: tokens.currency || MODEL_PRICE_CATALOG_CURRENCY,
    source: "catalog_estimate",
  };
}

function modelEntry(
  tenantId: string,
  connection: {
    id: string;
    kind: AiConnectionKind;
    base_url: string | null;
    preset_id?: string | null;
  },
  model: string,
): AiSetupModel {
  const price = priceFor(tenantId, model, connection);
  const provider = catalogModelProvider(model);
  const output = price?.output_per_mtok;
  return {
    connection_id: connection.id,
    model,
    name: modelDisplayName(vendorModelId(model)) ?? readableModelName(model),
    recommended: provider !== null && RECOMMENDED_MODELS[provider] === model,
    economical: output !== undefined && output <= MODEL_BADGE_OUTPUT_PRICE.economicalAtMost,
    capable: output !== undefined && output >= MODEL_BADGE_OUTPUT_PRICE.capableAtLeast,
    price,
    typical_reply_cost: price
      ? roundedReplyCost(typicalReplyCost(price.input_per_mtok, price.output_per_mtok))
      : null,
  };
}

function sortModels(a: AiSetupModel, b: AiSetupModel): number {
  if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
  if ((a.price === null) !== (b.price === null)) return a.price ? -1 : 1;
  return a.name.localeCompare(b.name, "en", { numeric: true });
}

export async function readAiSetup(
  db: Executor,
  tenantId: string,
  options: AiSetupOptions = {},
): Promise<AiSetupView> {
  const [rows, routes] = await Promise.all([
    listAiConnections(db, tenantId),
    readAiRoleRoutes(db, tenantId),
  ]);
  const chat = routes.filter((route) => route.role === SELECTION_ROLE);
  const lists = await Promise.all(
    rows.map((row) => listModels(db, tenantId, row.id, row.updated_at, options)),
  );
  const connections: AiSetupConnection[] = [];
  const models: AiSetupModel[] = [];
  rows.forEach((row, index) => {
    const listed = lists[index] ?? { status: "unreachable" as const, models: [] };
    const preset = aiConnectionPreset(row.kind, row.base_url, row.preset_id ?? null);
    connections.push({
      id: row.id,
      name: row.name,
      kind: row.kind,
      label: preset?.label ?? row.name,
      has_key: row.has_key,
      status: listed.status,
    });
    const known = new Set<string>();
    const chosen = chat.filter((route) => route.connection_id === row.id).map((r) => r.model);
    const tested = row.last_test_result?.model ? [row.last_test_result.model] : [];
    const ids = withoutDatedDuplicates(listed.models.filter(isChatModelId));
    for (const model of [...ids, ...chosen, ...tested]) {
      if (known.has(model)) continue;
      known.add(model);
      models.push(modelEntry(tenantId, row, model));
    }
  });
  models.sort(sortModels);
  const [primary, fallback] = chat;
  const target = (route: (typeof chat)[number] | undefined) =>
    route ? { connection_id: route.connection_id, model: route.model } : null;
  const role_overrides = OVERRIDE_ROLES.filter((role) => routes.some((r) => r.role === role));
  const usable = connections.some((connection) => connection.status !== "key_rejected");
  return {
    connections,
    models,
    selection: { primary: target(primary), fallback: target(fallback), role_overrides },
    next_step: !connections.length || !usable ? "connect" : primary ? "ready" : "choose_model",
  };
}

export function aiSetupCurrency(tenantId: string): string {
  return getConfig(tenantId).tokens.currency || "USD";
}

export async function writeAiSelection(
  db: Executor,
  actor: ConnectionActor,
  selection: { primary: AiSetupTarget; fallback: AiSetupTarget | null },
) {
  const targets = [selection.primary, ...(selection.fallback ? [selection.fallback] : [])];
  return replaceAiRoleRoute(db, actor, SELECTION_ROLE, targets);
}
