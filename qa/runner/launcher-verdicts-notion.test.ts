import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const made: string[] = [];
afterEach(() => {
  for (const path of made.splice(0)) rmSync(path, { recursive: true, force: true });
});

const GOALS = [
  ["locate-exact-database", "search"],
  ["query-ready-editorial-rows", "query-database"],
  ["create-and-reopen-page", "create-page"],
  ["reject-edit-and-recover-with-sibling-preserved", "update-page"],
  ["reopen-children-in-provider-order", "list-page-children"],
] as const;

const granted = (recipe: string) =>
  recipe === "update-page"
    ? {
        recipe,
        outcome: "failed",
        approval: "grant",
        provider_status: [400],
        expected_rejection: true,
      }
    : { recipe, outcome: "succeeded", approval: "grant", provider_status: [200] };

type Case = Record<string, unknown>;
const observed = (): Case[] =>
  GOALS.map(([id, recipe]) => ({
    id,
    expected: "expected",
    status: "passed",
    actual: { read: true },
    shipped_provider_outcome: [granted(recipe)],
  }));

function receipt(cases: Case[], http: unknown[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "notion-receipt-"));
  made.push(dir);
  const file = join(dir, "observations.json");
  writeFileSync(file, JSON.stringify({ release: "v1.0.0", cases, http }));
  const run = spawnSync("python3", [join(root, "qa/notion/receipt.py"), file, "v1.0.0"], {
    encoding: "utf8",
  });
  expect(run.stderr).toBe("");
  const rows = JSON.parse(run.stdout).cases as {
    id: string;
    status: string;
    steps: { status: string; actual: Record<string, unknown> }[];
  }[];
  const stock = rows.find((row) => row.id === "notion-editor-approve-unedited-published-recipe");
  return { rows, stock };
}

test("approved and executed untouched recipes pass the stock journey", () => {
  const { rows, stock } = receipt(observed());
  expect(rows.map((row) => row.status)).toEqual(Array(6).fill("passed"));
  expect(stock?.steps[0]?.status).toBe("passed");
});

test("an untouched recipe that is held or sends nothing fails the stock journey", () => {
  for (const outcome of ["held", "succeeded"]) {
    const cases = observed();
    cases[0] = {
      ...cases[0],
      status: "passed_with_explicit_configuration",
      shipped_provider_outcome: [
        { recipe: "search", outcome, approval: "apply-only", provider_status: [] },
      ],
    };
    const { rows, stock } = receipt(cases);
    expect(stock?.status).toBe("failed");
    expect(rows[0]?.status).toBe("passed");
  }
});

test("a harness stop on the way to the approval names its error and decides nothing", () => {
  const cases = observed();
  cases[2] = {
    ...cases[2],
    shipped_provider_outcome: [
      {
        recipe: "create-page",
        outcome: "held",
        approval: "apply-only",
        provider_status: [],
        approval_path_error: "approval click timeout",
      },
    ],
  };
  const { stock } = receipt(cases);
  expect(stock?.status).toBe("blocked");
  expect(stock?.steps[0]?.actual.reason).toBe("create-page: approval click timeout");
});

test("a rejected approval of an untouched recipe fails the stock journey", () => {
  const http = [{ surface: "cockpit", variant: "shipped", status: 403 }];
  expect(receipt(observed(), http).stock?.status).toBe("failed");
  expect(
    receipt(observed(), [{ surface: "cockpit", variant: "bound", status: 403 }]).stock?.status,
  ).toBe("passed");
});

test("a pass needs a bounded approval and every goal's untouched run", () => {
  const unbounded = observed().map((row) => ({
    ...row,
    shipped_provider_outcome: (row.shipped_provider_outcome as Case[]).map((run) => ({
      ...run,
      approval: "apply-only",
    })),
  }));
  expect(receipt(unbounded).stock?.status).toBe("blocked");
  const stopped = observed();
  stopped[4] = {
    ...stopped[4],
    status: "needs_review",
    actual: undefined,
    diagnostic: "approval click timeout",
    shipped_provider_outcome: [],
  };
  const { rows, stock } = receipt(stopped);
  expect(rows[4]?.status).toBe("blocked");
  expect(rows[4]?.steps[0]?.actual.harness_diagnostic).toBe("approval click timeout");
  expect(stock?.status).toBe("blocked");
  expect(stock?.steps[0]?.actual.reason).toContain("reopen-children-in-provider-order");
});

test("a product discrepancy is a failed journey, not a blocked one", () => {
  const cases = observed();
  cases[2] = {
    ...cases[2],
    status: "failed",
    actual: undefined,
    product_discrepancy: "two pages were created",
  };
  const row = receipt(cases).rows[2];
  expect(row?.status).toBe("failed");
  expect(row?.steps[0]?.actual.product_discrepancy).toBe("two pages were created");
});

test("a failed untouched run keeps its error in the stock journey", () => {
  const cases = observed();
  const run = {
    recipe: "get-page",
    outcome: "failed",
    approval: "grant",
    provider_status: [],
    error: "execution_authority_changed",
    message: "Read request differs from its reviewed resource path",
  };
  cases[2] = { ...cases[2], shipped_provider_outcome: [granted("create-page"), run] };
  const { stock } = receipt(cases);
  expect(stock?.status).toBe("failed");
  expect(stock?.steps[0]?.actual.shipped_execution_outcomes).toContainEqual({
    source_goal: "create-and-reopen-page",
    ...run,
  });
  const source = readFileSync(join(root, "qa/notion/journey.mjs"), "utf8");
  expect(source).toContain("...(row.error?{error:row.error,message:row.message}:{}),");
});

test("the journey names every goal before the first step can stop it", () => {
  const source = readFileSync(join(root, "qa/notion/journey.mjs"), "utf8");
  for (const [id] of GOALS) expect(source).toContain(`  '${id}':'`);
  expect(source.indexOf("onEarlyStop(goals,")).toBeLessThan(source.indexOf("const boot=await"));
  expect(source).toContain("const grant=preview.eligible_for_repeated_runs===true;");
});
