import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { appendMessage } from "../conversations/persistence/index.ts";
import { conversations } from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import { grantHostedTrial } from "../identity/index.ts";
import { createDeterministicUuidFactory } from "../test-helpers/determinism/ids.ts";
import { waitFor } from "../test-helpers/determinism/wait.ts";
import { seedTenant } from "../test-helpers/seed.ts";
import { getMetrics, resetMetricsRegistryForTests } from "./metrics.ts";

const nextId = createDeterministicUuidFactory(46);
let testDb: TestDb;

function activationSamples(): number {
  const line = getMetrics()
    .render()
    .split("\n")
    .find((value) => value.startsWith("subkit_hosted_workspace_first_assistant_results_total{"));
  return Number(line?.split(/\s+/).at(-1) ?? 0);
}

async function conversation(tenant_id: string, surface: string): Promise<string> {
  const [row] = await testDb.db
    .insert(conversations)
    .values({ tenant_id, status: "active", surface })
    .returning({ id: conversations.id });
  if (!row) throw new Error("conversation insert failed");
  return row.id;
}

async function hostedTenant() {
  const tenant = await seedTenant(testDb.db, { origin: "self_hosted" });
  await grantHostedTrial(testDb.db, {
    tenant_id: tenant.id,
    owner_identity_id: nextId(),
  });
  return tenant;
}

describe("hosted workspace activation metric", () => {
  beforeAll(async () => {
    testDb = await createTestDb("hosted_activation_metric");
  });

  afterEach(() => {
    resetMetricsRegistryForTests();
  });

  afterAll(async () => {
    if (testDb) await testDb.cleanup();
  });

  test("counts the first non-empty assistant result once across conversations", async () => {
    const tenant = await hostedTenant();
    const first = await conversation(tenant.id, "web");
    const second = await conversation(tenant.id, "sk_interactive");

    await appendMessage(testDb.db, tenant.id, first, "assistant", { text: "  " });
    await Promise.all([
      appendMessage(testDb.db, tenant.id, first, "assistant", { text: "ready" }),
      appendMessage(testDb.db, tenant.id, second, "assistant", { text: "also ready" }),
    ]);
    await waitFor(() => activationSamples() === 1, {
      label: "atomic first workspace result metric",
    });

    await appendMessage(testDb.db, tenant.id, second, "assistant", { text: "later" });
    await waitFor(() => activationSamples() === 1, {
      label: "deduplicated workspace result metric",
    });
    expect(getMetrics().render()).toMatch(
      /subkit_hosted_workspace_first_assistant_results_total\{surface="(?:web|sk_interactive)"\} 1/,
    );
  });

  test("does not count self-hosted assistant results", async () => {
    const tenant = await seedTenant(testDb.db, { origin: "self_hosted" });
    const id = await conversation(tenant.id, "web");
    await appendMessage(testDb.db, tenant.id, id, "assistant", { text: "ready" });
    await waitFor(
      async () => {
        const rows = await testDb.db
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.id, id));
        return rows.length === 1;
      },
      { label: "assistant persistence" },
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(activationSamples()).toBe(0);
  });
});
