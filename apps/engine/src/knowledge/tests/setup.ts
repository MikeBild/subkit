import { workflows } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { seedTenant } from "../../test-helpers/seed.ts";

import { ensureTestConfig } from "../../test-helpers/test-config.ts";

export interface KnowledgeTestCtx {
  testDb: TestDb;
  tenantId: string;
  workflowId: string;
  cleanup: () => Promise<void>;
}

export async function createKnowledgeTestCtx(label: string): Promise<KnowledgeTestCtx> {
  await ensureTestConfig();
  const testDb = await createTestDb(`knowledge-${label}`);
  const tenant = await seedTenant(testDb.db, {
    slug: `t-${label}`,
    display_name: `Knowledge ${label}`,
  });

  const [workflow] = await testDb.db
    .insert(workflows)
    .values({
      tenant_id: tenant.id,
      slug: `wf-${label}`,
      name: `Test Workflow ${label}`,
      lifecycle: "active",
    })
    .returning();
  if (!workflow) throw new Error("seed workflow failed");

  return {
    testDb,
    tenantId: tenant.id,
    workflowId: workflow.id,
    cleanup: testDb.cleanup,
  };
}
