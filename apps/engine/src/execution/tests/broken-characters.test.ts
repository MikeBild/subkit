import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { executionSteps } from "../../db/schema/index.ts";
import {
  type MemoryOffloadStorage,
  useMemoryOffloadStorage,
} from "../../test-helpers/offload-storage.ts";
import { runExecution } from "../engine.ts";
import {
  createEngineCtx,
  createMockServer,
  createWorkflowRow,
  type EngineTestCtx,
  jsonResponse,
  type MockServer,
} from "./setup.ts";

const HALF_EMOJI = "😀".slice(0, 1);
const NUL = "\u0000";

let ctx: EngineTestCtx;
let storage: MemoryOffloadStorage;
let mock: MockServer;
let writes = 0;

beforeAll(async () => {
  storage = await useMemoryOffloadStorage();
  ctx = await createEngineCtx("broken_chars");
  mock = await createMockServer((req, res) => {
    writes += 1;
    const padding = req.url?.startsWith("/big") ? "x".repeat(12 * 1024) : "";
    jsonResponse(res, 200, { note: `sent ${HALF_EMOJI}${NUL} ok`, padding });
  });
});

afterAll(async () => {
  await mock.close();
  await ctx.cleanup();
  await storage.restore();
});

async function runOnce(name: string, path: string) {
  const { workflow_id } = await createWorkflowRow(ctx, {
    name,
    steps: [
      { kind: "request", id: "send", method: "POST", url: `${mock.baseUrl}${path}`, body: {} },
    ],
  });
  const run = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: null,
  });
  const [step] = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(eq(executionSteps.execution_id, run.execution_id));
  return { run, step };
}

describe("a finished write whose answer holds characters Postgres refuses", () => {
  test("keeps the step succeeded and stores a readable answer", async () => {
    writes = 0;
    const { run, step } = await runOnce("small-broken", "/small");
    expect(writes).toBe(1);
    expect(run.status).toBe("succeeded");
    expect(step?.status).toBe("succeeded");
    expect(JSON.stringify(step?.output_preview)).toContain("sent \uFFFD\uFFFD ok");
  });

  test("stores an offloaded answer whose digest matches the stored bytes", async () => {
    const { step } = await runOnce("big-broken", "/big");
    expect(step?.status).toBe("succeeded");
    const uri = step?.result_storage_uri ?? "";
    expect(uri).toStartWith("s3://");
    const bytes = await storage.store.get(uri.replace(/^s3:\/\/test\//, ""));
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("sent \uFFFD\uFFFD ok");
    expect(step?.result_sha256).toBe(createHash("sha256").update(text).digest("hex"));
  });
});
