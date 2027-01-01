import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { connectors, tenants } from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import { runJs } from "../sandboxes/quickjs/runtime.ts";
import { resolveWorkflowReviewManifest } from "../workflows/index.ts";
import { inspectReportMessage } from "../workflows/report-delivery-boundary.ts";
import { type RequestStep, type StepDef, WorkflowDefSchema } from "../workflows/types.ts";
import { getSolutionRecipe, loadSolutionRecipes } from "./solutions.ts";
import { loadBuiltinTemplates } from "./templates.ts";

let testDb: TestDb;
let tenantId: string;
let gmailId: string;

beforeAll(async () => {
  testDb = await createTestDb("solution-mail-delivery");
  const [tenant] = await testDb.db
    .insert(tenants)
    .values({ slug: "solution-mail-delivery", display_name: "Solution mail delivery" })
    .returning();
  if (!tenant) throw new Error("tenant insert failed");
  tenantId = tenant.id;
  const template = loadBuiltinTemplates().find((entry) => entry.slug === "google-gmail");
  const [connector] = await testDb.db
    .insert(connectors)
    .values({
      tenant_id: tenantId,
      slug: "gmail",
      display_name: "Gmail",
      driver: "http",
      environment: "prod",
      auth_type: "none",
      base_url: template?.base_url ?? null,
    })
    .returning();
  if (!connector) throw new Error("connector insert failed");
  gmailId = connector.id;
});

afterAll(async () => {
  await testDb?.cleanup();
});

const watcher = () => {
  const recipe = getSolutionRecipe("web-watcher-to-email");
  if (!recipe) throw new Error("web-watcher-to-email missing");
  return recipe;
};

const gmailSends = (steps: StepDef[]): RequestStep[] =>
  steps.filter(
    (step): step is RequestStep =>
      step.kind === "request" && step.path === "/users/me/messages/send",
  );

async function runTransform(
  steps: StepDef[],
  id: string,
  input: unknown,
): Promise<Record<string, unknown>> {
  const step = steps.find((entry) => entry.id === id);
  if (step?.kind !== "transform" || !step.expression) throw new Error(`no transform ${id}`);
  const run = await runJs<Record<string, unknown>>({ code: step.expression, input, clock: null });
  return run.output as Record<string, unknown>;
}

describe("bug #1793: the built-in web watcher can be turned on", () => {
  test("the review finds no issue and offers repeated runs with a real Gmail connector", async () => {
    const recipe = watcher();
    const placeholder = recipe.required_connectors[0]?.placeholder ?? "missing";
    const definition = JSON.parse(JSON.stringify(recipe.workflow).replaceAll(placeholder, gmailId));
    const review = await resolveWorkflowReviewManifest(
      { tenant_id: tenantId, definition, environment: "prod" },
      testDb.db,
    );
    expect(review.manifest.issues).toEqual([]);
    expect(review.eligible_for_repeated_runs).toBe(true);
  });

  test("the declared delivery is the message the workflow builds", async () => {
    const { steps } = WorkflowDefSchema.parse(watcher().workflow);
    const settings = await runTransform(steps, "settings", {});
    const items = [{ url: "https://dealer.example/1", title: "Hit", summary: "Short", score: 95 }];
    const mail = await runTransform(steps, "build_mail", {
      scope: { settings: { data: settings }, fresh: { data: { items } } },
    });
    const message = inspectReportMessage({ raw: mail.raw });
    const [send] = gmailSends(steps);
    expect(message).toMatchObject({ ok: true, boundary: send?.report_delivery ?? "none" });
  });
});

test("bug #1793: a built-in Gmail send without a declared delivery takes its recipient from the run input", () => {
  const undeclared = loadSolutionRecipes().flatMap((recipe) => {
    const { steps } = WorkflowDefSchema.parse(recipe.workflow);
    return gmailSends(steps)
      .filter((step) => !step.report_delivery && !step.transactional_delivery)
      .map(() => ({
        slug: recipe.slug,
        input: /\bto: input\.input\.(\w+)/.exec(JSON.stringify(steps))?.[1],
      }));
  });
  expect(undeclared).toEqual([
    { slug: "daily-analytics-report", input: "recipient" },
    { slug: "weekly-run-digest", input: "recipient" },
  ]);
});
