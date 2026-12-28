import type { components } from "@cli-core/engine-api/openapi";
import { isOAuthClientRejectedReason } from "@shared/oauth-client-rejection.ts";
import type { CollectionConfig } from "@ui/lib/collection";
import { RUN_DAYS, type RunOutcome } from "@ui/lib/run-history";
import { catalogCollectionConfig } from "@/lib/catalog-collection";
import { connectorRetirement } from "./connector-retirement";

type Connector = components["schemas"]["Connector"];
export type Health = "healthy" | "retiring" | "degraded" | "gone" | "clientRejected" | "reauth";
export type Env = "test" | "prod";
export type SignInMethod = "account" | "key" | "secured";
export const HEALTH_TONE = {
  healthy: "success",
  retiring: "info",
  degraded: "warning",
  gone: "danger",
  clientRejected: "danger",
  reauth: "danger",
} as const;

type HealthFacts = Pick<Connector, "health_state" | "needs_reauth"> &
  Partial<Pick<Connector, "health_error_code" | "sunset_at" | "auth_failed_reason">>;

export function connectorHealth(c: HealthFacts, now = new Date()): Health {
  if (c.needs_reauth && isOAuthClientRejectedReason(c.auth_failed_reason)) return "clientRejected";
  if (c.needs_reauth || c.health_state === "needs_reauth") return "reauth";
  const retirement = connectorRetirement(c, now);
  if (retirement) return retirement.kind;
  return c.health_state === "ok" ? "healthy" : "degraded";
}

function needsAttention(c: HealthFacts, now = new Date()): boolean {
  const health = connectorHealth(c, now);
  if (health === "retiring") return connectorRetirement(c, now)?.urgent === true;
  return health !== "healthy";
}

export function signInMethod(authType: Connector["auth_type"]): SignInMethod {
  if (authType === "oauth2" || authType === "oauth2_client") return "account";
  if (
    authType === "aws_sigv4" ||
    authType === "signed_jwt" ||
    authType === "token_mint" ||
    authType === "oauth2_private_key"
  )
    return "secured";
  return "key";
}

export interface ConnectorCard {
  id: string;
  name: string;
  account: string;
  env: Env;
  health: Health;
  attention: boolean;
  method: SignInMethod;
  lastSync: string;
  usedBy: number;
  enabled: boolean;
  kind: ConnectorKind | null;
  category: string;
  describedBy: unknown;
  driver: string | null;
  tools: number | null;
}

export type ConnectorKind = "oauth" | "mcp" | "key";
export const CONNECTOR_KINDS: readonly ConnectorKind[] = ["oauth", "mcp", "key"];

export function connectorKind(c: Pick<Connector, "driver" | "auth_type">): ConnectorKind | null {
  if (c.driver === "mcp") return "mcp";
  if (
    c.auth_type === "oauth2" ||
    c.auth_type === "oauth2_client" ||
    c.auth_type === "oauth2_private_key"
  )
    return "oauth";
  if (["header", "query", "bearer", "basic", "aws_sigv4"].includes(c.auth_type)) return "key";
  return null;
}

export function connectorCard(c: Connector, usedBy: number): ConnectorCard {
  return {
    id: c.id,
    name: c.display_name,
    account: c.slug,
    env: c.environment === "prod" ? "prod" : "test",
    health: connectorHealth(c),
    attention: needsAttention(c),
    method: signInMethod(c.auth_type),
    lastSync: c.last_tested_at ?? c.updated_at,
    usedBy,
    enabled: c.enabled,
    kind: connectorKind(c),
    category: c.category,
    describedBy: c.description_source,
    driver: c.driver || null,
    tools: c.driver === "mcp" && typeof c.tools_count === "number" ? c.tools_count : null,
  };
}

export function usageBySlug(
  workflows: readonly { connectors: readonly string[] }[],
): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of workflows)
    for (const slug of new Set(w.connectors)) m.set(slug, (m.get(slug) ?? 0) + 1);
  return m;
}

export function sortCards(cards: readonly ConnectorCard[]): ConnectorCard[] {
  const rank: Record<Health, number> = {
    clientRejected: 0,
    reauth: 0,
    gone: 1,
    degraded: 2,
    retiring: 3,
    healthy: 4,
  };
  return [...cards].sort((a, b) => rank[a.health] - rank[b.health] || a.name.localeCompare(b.name));
}

export const SIGNIN_EVENT = "connector.oauth.signin_finished";

export interface SigninFinished {
  connectorId: string;
  outcome: "succeeded" | "failed";
  reason: string | null;
}

export function signinFinished(event: string, data: string): SigninFinished | null {
  if (event !== SIGNIN_EVENT) return null;
  let body: unknown;
  try {
    body = JSON.parse(data);
  } catch {
    return null;
  }
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.connector_id !== "string") return null;
  if (b.outcome !== "succeeded" && b.outcome !== "failed") return null;
  return {
    connectorId: b.connector_id,
    outcome: b.outcome,
    reason: typeof b.reason === "string" ? b.reason : null,
  };
}

export function signinStrip(s: SigninFinished): {
  tone: "success" | "danger";
  key: "cn.signin.succeeded" | "cn.signin.failed";
} {
  return s.outcome === "succeeded"
    ? { tone: "success", key: "cn.signin.succeeded" }
    : { tone: "danger", key: "cn.signin.failed" };
}

export type TestOutcome = "ok" | "unverified" | "slow" | "failed";
export function testOutcome(
  r: { ok: boolean; warning_only?: boolean | undefined },
  health: Health,
): TestOutcome {
  if (r.warning_only) return "unverified";
  if (!r.ok) return "failed";
  return health === "degraded" ? "slow" : "ok";
}

export interface ConnectorCollectionLabels {
  all: string;
  attention: string;
  noGroup: string;
  category: string;
  kind: string;
  status: string;
  categoryName(category: string): string;
  kindName(kind: ConnectorKind | null): string;
  healthName(health: Health): string;
}

export function connectorSearchText(c: ConnectorCard): string {
  return [c.name, c.account, c.category].join(" ");
}

export function connectorCollectionConfig(
  cards: readonly ConnectorCard[],
  labels: ConnectorCollectionLabels,
): CollectionConfig<ConnectorCard> {
  return catalogCollectionConfig(cards, {
    id: (c) => c.id,
    text: connectorSearchText,
    allLabel: labels.all,
    noGroupLabel: labels.noGroup,
    categoryLabel: labels.categoryName,
    filters: [
      { id: "attention", label: labels.attention, test: (c) => c.attention },
      ...CONNECTOR_KINDS.map((kind) => ({
        id: `kind-${kind}`,
        label: labels.kindName(kind),
        test: (c: ConnectorCard) => c.kind === kind,
      })),
    ],
    groupings: [
      { id: "category", label: labels.category, key: (c) => labels.categoryName(c.category) },
      { id: "kind", label: labels.kind, key: (c) => labels.kindName(c.kind) },
      { id: "status", label: labels.status, key: (c) => labels.healthName(c.health) },
    ],
  });
}

type ConnectorStats = components["schemas"]["StatsConnectorsResponse"];

function daysAgo(iso: string, now: Date): number {
  const today = new Date(now).setHours(0, 0, 0, 0);
  return Math.round((today - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
}

export function connectorUsageBars(
  stats: Pick<ConnectorStats, "groups"> | undefined,
  now: Date,
  days = RUN_DAYS,
): ReadonlyMap<string, RunOutcome[]> {
  const bars = new Map<string, RunOutcome[]>();
  for (const group of stats?.groups ?? []) {
    const id = group.key.connector_id;
    if (!id) continue;
    const row = bars.get(id) ?? Array.from({ length: days }, (): RunOutcome => "none");
    for (const bucket of group.buckets) {
      if (bucket.calls === 0) continue;
      const ago = daysAgo(bucket.ts, now);
      if (ago < 0 || ago >= days) continue;
      const index = days - 1 - ago;
      const failed = bucket.outcomes.error + bucket.outcomes.denied > 0;
      row[index] = failed ? "fail" : row[index] === "fail" ? "fail" : "success";
    }
    bars.set(id, row);
  }
  return bars;
}

export function usageWindowStart(now: Date, days = RUN_DAYS): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  return start.toISOString();
}

export type ConnectorAttention = "" | "not_ok";

const isAttention = (v: string): v is ConnectorAttention => v === "" || v === "not_ok";

export function attentionFromSearch(search: string): ConnectorAttention {
  const value = new URLSearchParams(search).get("health") ?? "";
  return isAttention(value) ? value : "";
}
