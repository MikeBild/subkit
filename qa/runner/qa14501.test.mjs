import { expect, test } from "bun:test";
import {
  NEIGHBOUR_NAME,
  NEIGHBOUR_SLUG,
  NEW_NAME,
  OLD_NAME,
  SLUG,
  exercise,
  expected,
  ids,
  judge,
} from "../cli/qa14501/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14501-cli";
const [id] = ids;

test(`AC-1/AC-2: ${id} is automated in the launcher suite that --only selects`, () => {
  expect(journey(id)?.status).toBe("automated");
  expect(journey(id).suite).toBe(suiteName);
  expect(journey(id).criteria).toEqual(expected);
  expect(journey(id).source.path).toBe("qa/cli/qa14501/cases.mjs");
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14501/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
  expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
});

test(`Rules: ${id} journey text is English`, () => {
  expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
});

test("AC-1: only the display name can make a run match the search, never a slug", () => {
  const needles = [OLD_NAME, NEW_NAME].map((name) => name.toLowerCase());
  for (const slug of [SLUG, NEIGHBOUR_SLUG]) for (const needle of needles) expect(slug.includes(needle)).toBe(false);
  for (const needle of needles) expect(NEIGHBOUR_NAME.toLowerCase().includes(needle)).toBe(false);
  expect(needles[0].includes(needles[1]) || needles[1].includes(needles[0])).toBe(false);
});

// ---- In-memory Engine and CLI behind the ports ----

const OWNER = "00000000-0000-4000-8000-0000000000a1";
const READER = "00000000-0000-4000-8000-0000000000c1";

function world(faults = {}) {
  const workflows = new Map();
  const executions = [];
  const claimed = [];
  const approvals = [];
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const run = (stdout, calls = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls });
  // The search as documented: name or slug contains the needle (case-insensitive). Faults model a history
  // that kept the old name, lost the runs, or swapped their IDs on rename.
  const search = (needle) => {
    const lower = needle.toLowerCase();
    return executions.filter((row) => {
      const workflow = workflows.get(row.workflow_id);
      const names = [workflow.slug, workflow.name, ...(faults.historyKeepsOldName ? [workflow.firstName] : [])];
      if (faults.searchIgnoresRenamedName && workflow.name !== workflow.firstName) names.splice(1, 1, workflow.firstName);
      if (faults.searchReturnsEverything) return true;
      return names.some((value) => value.toLowerCase().includes(lower));
    });
  };

  const cli = async (args) => {
    const [group, verb, target] = args;
    if (group === "workflows" && verb === "run") {
      const executionId = faults.duplicateIds && executions.length ? executions[0].id : uuid();
      executions.push({ id: executionId, workflow_id: target });
      return run(JSON.stringify({ execution_id: executionId, status: "succeeded" }), [{ method: "POST", path: "/v1/executions", status: 200 }]);
    }
    if (group === "workflows" && verb === "patch") {
      if (faults.patchRefused) return run("", [], 1, "error: forbidden");
      const workflow = workflows.get(target);
      workflow.name = args[args.indexOf("--name") + 1];
      if (faults.renameChangesSlug) workflow.slug = "synthetic-evening-handover-ledger";
      if (faults.renameRotatesIds) for (const row of executions) if (row.workflow_id === target) row.id = uuid();
      return run(JSON.stringify({ id: workflow.id, name: workflow.name, slug: workflow.slug }));
    }
    if (group === "executions" && verb === "get") {
      const row = executions.find((execution) => execution.id === target);
      if (faults.cliGetFails) return run("", [], 1, "error: not found");
      return run(JSON.stringify({ id: row.id, workflow_id: faults.cliShowsOtherWorkflow ? "wf-other" : row.workflow_id }));
    }
    throw new Error(`unexpected CLI ${args.join(" ")}`);
  };

  const request = async (path, { method = "GET", body } = {}) => {
    if (method === "POST" && path === "/v1/workflows") {
      const workflow = { id: uuid(), current_version_id: uuid(), name: body.name, firstName: body.name, slug: body.slug };
      workflows.set(workflow.id, workflow);
      return { id: workflow.id, current_version_id: workflow.current_version_id, name: workflow.name, slug: workflow.slug };
    }
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const probe = async (path, { as } = {}) => {
    expect(as).toBe("reader");
    const [base, query] = path.split("?");
    if (base === "/v1/executions") {
      if (faults.searchForbidden) return { status: 403, body: { code: "forbidden" } };
      const rows = search(new URLSearchParams(query).get("q"));
      return { status: 200, body: { items: rows.map((row) => ({ id: row.id, workflow_id: row.workflow_id })) } };
    }
    const execution = base.match(/^\/v1\/executions\/(.+)$/);
    if (execution) {
      const row = executions.find((candidate) => candidate.id === execution[1]);
      return row ? { status: 200, body: { id: row.id, workflow_id: row.workflow_id } } : { status: 404, body: { code: "not_found" } };
    }
    const workflow = base.match(/^\/v1\/workflows\/(.+)$/);
    if (workflow) {
      const row = workflows.get(workflow[1]);
      return { status: 200, body: { id: row.id, name: faults.readerSeesOldName ? row.firstName : row.name, slug: row.slug } };
    }
    throw new Error(`unexpected probe ${path}`);
  };
  const ports = {
    cli,
    request,
    probe,
    session: async (path, { body }) => { approvals.push({ path, max_runs: body.max_runs }); return { id: "authority" }; },
    principals: { owner: OWNER, ownerKey: "key", reader: READER },
    now: () => "2026-12-27T12:00:00.000Z",
    execution: (executionId) => claimed.push(executionId),
  };
  return { ports, claimed, approvals, executions };
}

const verdict = async (faults) => judge(0, await exercise(0, world(faults).ports));

test("AC-1: the earlier runs found by the new name with the same IDs, and not by the old name, pass", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  const runs = result.observation.runs.map((row) => row.executionId);
  expect(state.claimed).toEqual(runs);
  expect(state.approvals.map((row) => row.max_runs)).toEqual([2, 1]);
  expect(result.observation.before.ids).toEqual(runs.slice(0, 2).sort());
  expect(result.observation.after.ids).toEqual(result.observation.before.ids);
  expect(result.observation.obsolete.ids).toEqual([]);
  expect(result.observation.reopened.map((row) => row.id)).toEqual(result.observation.after.ids);
  expect(result.observation.current).toEqual({ status: 200, name: NEW_NAME, slug: SLUG });
});

test("AC-1: a search that does not follow the new display name fails", async () => {
  const result = await verdict({ searchIgnoresRenamedName: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("after the rename the new display name found []");
  expect(result.actual).toContain("after the rename the old display name still found");
});

test("AC-1: a history that still matches the old display name fails", async () => {
  const result = await verdict({ historyKeepsOldName: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("after the rename the old display name still found");
});

test("AC-1: runs that come back under new IDs after the rename fail", async () => {
  const result = await verdict({ renameRotatesIds: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("after the rename the new display name found");
  expect(result.actual).toContain("instead of the earlier runs");
});

test("AC-1: a rename that changes the slug fails", async () => {
  const result = await verdict({ renameChangesSlug: true });
  expect(result.actual).toContain("workflows patch --name answered name");
  expect(result.actual).toContain("the rename changed the slug");
});

test("AC-1: a search that returns the neighbouring workflow's run fails", async () => {
  const result = await verdict({ searchReturnsEverything: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("before the rename the old display name found");
  expect(result.actual).toContain("old display name still found");
});

test("AC-1: a refused rename, an unreadable history or a reader without the new name fails", async () => {
  expect((await verdict({ patchRefused: true })).actual).toContain("workflows patch --name exited 1");
  expect((await verdict({ searchForbidden: true })).actual).toContain("as HTTP 403");
  expect((await verdict({ readerSeesOldName: true })).actual).toContain(`reads the workflow name ${JSON.stringify(OLD_NAME)}`);
  expect((await verdict({ duplicateIds: true })).actual).toContain("share execution IDs");
});

test("AC-1: a run the CLI cannot reopen as the same run of the workflow fails", async () => {
  expect((await verdict({ cliGetFails: true })).actual).toContain("--json exited 1");
  expect((await verdict({ cliShowsOtherWorkflow: true })).actual).toContain("instead of the same run of");
});

test("AC-1: a failed CLI run stops the journey with the run's error", async () => {
  const observation = {
    workflow: { id: "wf" },
    runs: [{ exit: 1, stderr: "error: no execution authority", workflowId: "wf", executionId: null }],
  };
  const result = judge(0, observation);
  expect(result.status).toBe("failed");
  expect(result.actual).toBe("workflows run wf failed (exit 1: error: no execution authority)");
});
