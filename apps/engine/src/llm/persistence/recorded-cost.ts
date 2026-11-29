import { sql } from "drizzle-orm";
import type { RecordedConnectionCost } from "../pricing.ts";

type CostKey = Pick<RecordedConnectionCost, "price_source" | "currency"> | { currency?: never };

export const connectionCostKey = sql<CostKey | null>`case when llm_usage.connection_id is not null
  then coalesce((llm_usage.connection_cost - 'amount' - 'cache_savings') ||
    jsonb_build_object('zero', (llm_usage.connection_cost ->> 'amount')::float8 = 0
      and (llm_usage.connection_cost ->> 'cache_savings')::float8 = 0), '{}'::jsonb) end`;
export const connectionCostAmount = sql<number>`sum((llm_usage.connection_cost ->> 'amount')::float8)`;
export const connectionCacheSavings = sql<number>`sum((llm_usage.connection_cost ->> 'cache_savings')::float8)`;

export function recordedGroupCost(
  key: CostKey | null,
  amount: unknown,
  savings: unknown,
): { recorded_cost?: RecordedConnectionCost | null } {
  if (key === null) return {};
  if (!key.currency) return { recorded_cost: null };
  return {
    recorded_cost: {
      currency: key.currency,
      price_source: key.price_source,
      amount: Number(amount),
      cache_savings: Number(savings),
    },
  };
}
