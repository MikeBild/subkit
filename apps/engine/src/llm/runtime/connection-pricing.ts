import { aiConnectionPreset } from "@shared/llm-providers.ts";
import { getConfig } from "../../config/index.ts";
import type { Executor } from "../../db/index.ts";
import { effectiveModelPrices, MODEL_PRICE_CATALOG_CURRENCY } from "../model-price-catalog.ts";
import {
  costAtRate,
  findModelPrice,
  type PricedTokens,
  type RecordedConnectionCost,
  type SourcedModelPrice,
  vendorModelId,
} from "../pricing.ts";
import { fetchConnectionModelCatalog } from "./connection-model-catalog.ts";
import { type ModelDetails, openRouterModelsUrl } from "./connection-model-response.ts";
import { type AiRuntimeConnection, aiConnectionEndpoint } from "./connection-transport.ts";

export interface ConnectionQuote {
  currency: string;
  rate: SourcedModelPrice;
  requestFee: number;
  cacheReadKnown: boolean;
  cacheWriteKnown: boolean;
}

export function connectionQuote(
  tenantId: string,
  model: string,
  connection: AiRuntimeConnection,
  pricing: ModelDetails["pricing"],
): ConnectionQuote | null {
  if (pricing)
    return {
      currency: pricing.currency,
      rate: {
        model,
        price_source: "connection",
        input_per_mtok: pricing.input_per_mtok,
        output_per_mtok: pricing.output_per_mtok,
        cache_read_per_mtok: pricing.cache_read_per_mtok ?? 0,
        cache_write_per_mtok: pricing.cache_write_per_mtok ?? 0,
      },
      requestFee: pricing.per_request ?? 0,
      cacheReadKnown: pricing.cache_read_per_mtok !== undefined,
      cacheWriteKnown: pricing.cache_write_per_mtok !== undefined,
    };
  if (connection.baseUrl !== null) return gatewayEstimateQuote(tenantId, model, connection);
  const tokens = getConfig(tenantId).tokens;
  const found = findModelPrice(model, effectiveModelPrices(tokens));
  if (!found) return gatewayEstimateQuote(tenantId, model, connection);
  return {
    currency: tokens.currency || MODEL_PRICE_CATALOG_CURRENCY,
    rate: { ...found.rate, price_source: found.source },
    cacheReadKnown: true,
    cacheWriteKnown: true,
    requestFee: 0,
  };
}

export function isGatewayConnection(
  connection: Pick<AiRuntimeConnection, "kind" | "baseUrl" | "presetId">,
): boolean {
  return (
    connection.kind === "ai_gateway" ||
    aiConnectionPreset(connection.kind, connection.baseUrl, connection.presetId ?? null)?.group ===
      "gateway"
  );
}

export function gatewayEstimateQuote(
  tenantId: string,
  model: string,
  connection: Pick<AiRuntimeConnection, "kind" | "baseUrl" | "presetId">,
): ConnectionQuote | null {
  if (!isGatewayConnection(connection)) return null;
  const tokens = getConfig(tenantId).tokens;
  const found = findModelPrice(vendorModelId(model), effectiveModelPrices(tokens));
  if (!found) return null;
  return {
    currency: tokens.currency || MODEL_PRICE_CATALOG_CURRENCY,
    rate: { ...found.rate, price_source: "catalog_estimate" },
    cacheReadKnown: true,
    cacheWriteKnown: true,
    requestFee: 0,
  };
}

export async function loadConnectionQuote(
  db: Executor,
  tenantId: string,
  connection: AiRuntimeConnection,
  model: string,
) {
  const endpoint = aiConnectionEndpoint(connection);
  const suppliesRates =
    endpoint &&
    (endpoint.dialect === "ollama" || `${endpoint.baseURL}/models` === openRouterModelsUrl);
  const catalog = suppliesRates
    ? await fetchConnectionModelCatalog(db, tenantId, connection, model)
    : null;
  return connectionQuote(
    tenantId,
    model,
    connection,
    catalog?.status === "ok" ? (catalog.details?.pricing ?? null) : null,
  );
}

export function costOfConnectionCalls(
  quote: ConnectionQuote | null | undefined,
  calls: readonly (Pick<PricedTokens, "cache_read_tokens" | "cache_creation_tokens"> & {
    prompt_tokens: number | undefined;
    completion_tokens: number | undefined;
  })[],
): RecordedConnectionCost | null {
  if (!quote || calls.length === 0) return null;
  let amount = 0;
  let savings = 0;
  for (const call of calls) {
    if (
      (call.cache_read_tokens && !quote.cacheReadKnown) ||
      (call.cache_creation_tokens && !quote.cacheWriteKnown)
    )
      return null;
    if (
      (call.prompt_tokens === undefined && quote.rate.input_per_mtok !== 0) ||
      (call.completion_tokens === undefined && quote.rate.output_per_mtok !== 0)
    )
      return null;
    const cost = costAtRate(
      {
        ...call,
        prompt_tokens: call.prompt_tokens ?? 0,
        completion_tokens: call.completion_tokens ?? 0,
      },
      quote.rate,
    );
    amount += cost.amount + quote.requestFee;
    savings += cost.cache_savings;
  }
  return {
    currency: quote.currency,
    price_source: quote.rate.price_source,
    amount,
    cache_savings: savings,
  };
}
