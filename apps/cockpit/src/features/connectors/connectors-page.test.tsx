import { afterAll, afterEach, beforeAll, expect, mock, setSystemTime, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { loginHref } from "@/app/login-href";
import { useOptionalSession } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import { CONNECTOR_USAGE_KEY } from "./hooks/use-connector-usage";

const session = { permissions: ["connector:read", "connector:oauth", "vault:write"] };
mock.module("@/app/session", () => ({
  loginHref,
  useSession: () => useOptionalSession() ?? session,
  useSessionUpdate: () => () => {},
}));
const { ConnectorsPage } = await import("./index");

const connector = (id: string, name: string, over: Record<string, unknown>) => ({
  id,
  display_name: name,
  slug: name.toLowerCase(),
  environment: "prod",
  health_state: "ok",
  needs_reauth: false,
  auth_type: "oauth2",
  last_tested_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
  enabled: true,
  category: "communication",
  ...over,
});

const clients: QueryClient[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  session.permissions = ["connector:read", "connector:oauth", "vault:write"];
});

function page(items: ReturnType<typeof connector>[], usage?: unknown) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } },
  });
  clients.push(client);
  client.setQueryData(["catalog", "connectors", "cards"], { items, total: items.length });
  if (usage) client.setQueryData([...CONNECTOR_USAGE_KEY], usage);
  return renderInRouter(
    <QueryClientProvider client={client}>
      <ConnectorsPage />
    </QueryClientProvider>,
  );
}

const NOW = new Date(2026, 11, 5, 10);

beforeAll(() => setSystemTime(NOW));
afterAll(() => setSystemTime());

function today(): string {
  return new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()).toISOString();
}

const latency = { total: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };

test("UI-22 AC-2: each connector row leads with its entity icon, shows a status dot and 14 days of real usage", async () => {
  session.permissions = [...session.permissions, "stats:read"];
  const markup = await page([connector("a", "Gmail", {})], {
    groups: [
      {
        key: { connector_id: "a" },
        buckets: [
          {
            ts: today(),
            calls: 3,
            latency_ms: latency,
            outcomes: { success: 3, denied: 0, error: 0 },
          },
        ],
        totals: {
          calls: { total: 3, by_outcome: { success: 3, denied: 0, error: 0 } },
          latency_ms: latency,
        },
      },
    ],
  });
  const row = markup.slice(markup.indexOf('data-slot="collection"'));
  expect(row.indexOf('data-slot="kind-icon"')).toBeGreaterThan(-1);
  expect(row.indexOf('data-slot="kind-icon"')).toBeLessThan(row.indexOf("Gmail"));
  expect(row).toMatch(
    /<span aria-hidden="true" class="inline-block size-2 shrink-0 rounded-full bg-[a-z]+"><\/span>Gesund/,
  );
  expect(row).toContain('data-slot="run-bars"');
  expect(row.match(/data-outcome="/g)?.length).toBe(14);
  expect(row.match(/data-outcome="success"/g)?.length).toBe(1);
});

test("without stats access the rows show no usage bars rather than invented ones", async () => {
  const markup = await page([connector("a", "Gmail", {})]);
  expect(markup).toContain('data-slot="kind-icon"');
  expect(markup).not.toContain('data-slot="run-bars"');
});

test("a connector that needs sign-in comes first and offers the re-sign-in action", async () => {
  const markup = await page([
    connector("a", "Gmail", {}),
    connector("b", "HubSpot", { needs_reauth: true, environment: "dev" }),
  ]);
  expect(markup.indexOf("HubSpot")).toBeLessThan(markup.indexOf("Gmail"));
  expect(markup).toContain("Neu anmelden");
  expect(markup).toContain("Echtbetrieb");
  expect(markup).toContain("2 Konnektoren");
  expect(markup.indexOf('data-testid="cn-summary"')).toBeLessThan(
    markup.indexOf('data-slot="collection"'),
  );
  expect(markup).toContain('data-testid="page-help"');
  expect(markup).not.toContain('data-testid="connectors-create"');
});

test("category filters use humanized labels", async () => {
  const markup = await page([
    connector("a", "Gmail", { category: "ai" }),
    connector("b", "HubSpot", { category: "m314-2" }),
    connector("c", "Slack", { category: "subkit-support-admin" }),
  ]);
  for (const label of [">AI<", ">M314-2<", ">SubKit Support Admin<"])
    expect(markup).toContain(label);
  expect(markup).not.toContain(">M314 2<");
});
