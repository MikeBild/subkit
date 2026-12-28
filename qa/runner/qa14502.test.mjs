import { expect, test } from "bun:test";
import {
  CACHED_DAY,
  CACHE_MODEL,
  CONNECTOR,
  CONTROL_DAY,
  LEDGER,
  PRICES,
  exercise,
  expected,
  formula,
  ids,
  judge,
} from "../mcp/qa14502/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14502-mcp";
const [READER_CASE, USAGE_CASE, PROMOTE_CASE] = [0, 1, 2];

test("AC-1/AC-2/AC-3/AC-4: the three journeys are automated in the launcher suite that --only selects", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/mcp/qa14502/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
  for (const id of ids) {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).surface).toBe("mcp");
    expect(journey(id).source.path).toBe("qa/mcp/qa14502/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  }
});

test("Rules: the verdicts judge exactly the catalog criteria, in English", () => {
  for (const [index, id] of ids.entries()) {
    expect(journey(id).criteria.map((line) => line.replace(/\.?$/, ".")).join(" ")).toBe(expected[index]);
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  }
});

test("AC-2: the documented formula gives 0.40 USD saved at 1.00 USD, the uncached control 1.40 USD without savings", () => {
  expect(formula(LEDGER[0], PRICES[0])).toEqual({ amount: 1, cache_savings: 0.4 });
  expect(formula(LEDGER[1], PRICES[0])).toEqual({ amount: 1.4, cache_savings: 0 });
  expect(LEDGER[0].cache_read_tokens).toBe(50000);
  expect(PRICES[0]).toMatchObject({ input_per_mtok: 10, cache_read_per_mtok: 2 });
  expect(LEDGER.map((row) => row.created_at.slice(0, 10))).toEqual([CACHED_DAY.from.slice(0, 10), CONTROL_DAY.from.slice(0, 10)]);
});

// ---- In-memory Engine, CLI and MCP behind the ports ----

const OWNER = "00000000-0000-4000-8000-0000000000a1";
const READER = "00000000-0000-4000-8000-0000000000c1";
const TENANT = "00000000-0000-4000-8000-0000000000f1";

function world(faults = {}) {
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const workflows = new Map();
  const executions = [];
  const claimed = [];
  const connectors = [];
  const audit = [];
  const pendingCalls = new Map();
  let prices = [];
  let ledger = [];
  const reads = [];
  // The documented cost of the owner's ledger rows inside a window.
  const cost = ({ from, to }) => {
    const rows = ledger.filter((row) => row.created_at >= from && row.created_at < to);
    const price = prices.find((row) => row.model === CACHE_MODEL);
    let amount = 0;
    let cache_savings = 0;
    for (const row of rows) {
      const result = formula(row, price);
      amount += result.amount;
      cache_savings += result.cache_savings;
    }
    if (faults.savingsIgnoreCache) cache_savings = 0;
    if (faults.cacheBilledAtFullPrice) amount = rows.reduce((sum, row) => sum + formula({ ...row, cache_read_tokens: 0 }, price).amount, 0);
    return { amount: Math.round(amount * 1e6) / 1e6, cache_savings: Math.round(cache_savings * 1e6) / 1e6, currency: "USD" };
  };
  const json = (value) => JSON.stringify(value);

  const request = async (path, { as, method = "GET", body, headers } = {}) => {
    expect(as).toBe("owner");
    if (method === "POST" && path === "/v1/workflows") {
      const workflow = { id: uuid(), current_version_id: uuid(), name: body.name, slug: body.slug };
      workflows.set(workflow.id, workflow);
      return workflow;
    }
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    if (method === "POST" && path === "/v1/executions") {
      expect(headers["x-subkit-environment"]).toBe("dev");
      const row = { id: uuid(), workflow_id: body.workflow_id, status: "succeeded" };
      executions.push(row);
      return { execution_id: row.id, status: row.status };
    }
    if (method === "PUT" && path === "/v1/settings/tokens.prices") { prices = body.value; return { value: prices }; }
    if (method === "POST" && path === "/v1/connectors") {
      const row = { id: uuid(), slug: body.slug, environment: body.environment };
      connectors.push(row);
      return row;
    }
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const probe = async (path, { as } = {}) => {
    expect(as).toBe("reader");
    reads.push(path);
    const [base, query] = path.split("?");
    const params = new URLSearchParams(query);
    const execution = base.match(/^\/v1\/executions\/(.+)$/);
    if (execution) {
      const row = executions.find((candidate) => candidate.id === execution[1]);
      return row ? { status: 200, body: row } : { status: 404, body: { code: "not_found" } };
    }
    if (base === "/v1/settings/tokens.prices") return { status: 200, body: { value: prices } };
    if (base === "/v1/stats/llm") {
      expect(params.get("user_id")).toBe(OWNER);
      return { status: 200, body: { cost: cost({ from: params.get("from"), to: params.get("to") }) } };
    }
    if (base === "/v1/connectors") {
      const items = connectors.filter((row) => row.environment === params.get("environment") && row.slug.includes(params.get("q")));
      return { status: 200, body: { items } };
    }
    if (base === "/v1/audit-log") {
      const items = audit.filter((row) => (!params.get("resource_id") || row.resource_id === params.get("resource_id"))
        && (!params.get("action") || row.action === params.get("action")));
      return { status: 200, body: { items } };
    }
    throw new Error(`unexpected probe ${path}`);
  };
  const cli = async (args) => {
    const run = (stdout, exit = 0, stderr = "") => ({ exit, stdout, stderr });
    if (args[0] === "executions" && args[1] === "get") {
      if (faults.cliGetFails) return run("", 1, "error: not found");
      const row = faults.cliShowsNeighbour ? executions[1] : executions.find((candidate) => candidate.id === args[2]);
      return run(json(row));
    }
    if (args[0] === "stats" && args[1] === "llm") {
      const option = (name) => args[args.indexOf(name) + 1];
      expect(option("--user-id")).toBe(OWNER);
      const report = cost({ from: option("--from"), to: option("--to") });
      if (faults.cliRoundsSavings) report.cache_savings = 0.5;
      return run(json({ cost: report }));
    }
    throw new Error(`unexpected CLI ${args.join(" ")}`);
  };
  const mcp = async (mode) => {
    const tools = mode === "admin"
      ? ["confirm_tool_call", "get_execution", "get_llm_usage", "promote_connector"]
      : ["get_execution", "get_llm_usage"].filter((tool) => !(faults.hideGetExecution && tool === "get_execution"));
    const call = async (tool, args) => {
      if (tool === "get_execution") {
        const row = faults.mcpShowsOtherWorkflow
          ? { ...executions.find((candidate) => candidate.id === args.id), workflow_id: "wf-other" }
          : executions.find((candidate) => candidate.id === args.id);
        return { protocol_error: false, ok: true, data: { execution: row } };
      }
      if (tool === "get_llm_usage") {
        const report = cost(args);
        if (faults.mcpCostDiffers) report.amount = 1.4;
        return { protocol_error: false, ok: true, data: { cost: report } };
      }
      if (tool === "promote_connector") {
        if (faults.promotesWithoutAsking) {
          connectors.push({ id: uuid(), slug: CONNECTOR.slug, environment: "prod" });
          return { protocol_error: false, ok: true, data: {} };
        }
        const id = uuid();
        pendingCalls.set(id, { args, granted: false });
        if (faults.promotesBeforeConfirmation) connectors.push({ id: uuid(), slug: CONNECTOR.slug, environment: "prod" });
        return { protocol_error: false, status: "needs_confirm", tool, tool_call_id: id,
          ...(faults.noApprovalLink ? {} : { approval_url: `http://127.0.0.1:1/v1/tool-approvals/decide?grant=skag_${id}` }) };
      }
      if (tool === "confirm_tool_call") {
        const pending = pendingCalls.get(args.confirm_id);
        if (!pending?.granted) return { protocol_error: true, ok: false, error_code: "approval_pending" };
        if (!faults.confirmDoesNothing) connectors.push({ id: uuid(), slug: CONNECTOR.slug, environment: "prod" });
        audit.push({ action: "connector.environment_promoted", resource_id: connectors.at(-1).id, actor_id: OWNER });
        return { protocol_error: false, ok: true, data: {} };
      }
      throw new Error(`unexpected tool ${tool}`);
    };
    return { tools, call };
  };
  const page = async (url, { method = "GET", form } = {}) => {
    const id = new URL(url).searchParams.get("grant").replace("skag_", "");
    if (method === "GET") {
      if (faults.pageWithoutForm) return { status: 302, text: "" };
      return { status: 200, text: `<form><input type="hidden" name="grant" value="skag_${id}"><input type="hidden" name="csrf_token" value="c&amp;1"><button name="decision" value="approve">Allow once</button></form>` };
    }
    expect(form).toMatchObject({ grant: `skag_${id}`, csrf_token: "c&1", decision: "approve" });
    pendingCalls.get(id).granted = true;
    audit.push({ action: "approval.granted", resource_id: id, actor_type: "user", actor_id: faults.auditNamesNobody ? null : OWNER });
    return { status: 200, text: "Allowed once" };
  };
  const ports = {
    request, probe, cli, mcp, page,
    session: async () => ({ id: "authority" }),
    ledger: async (rows) => {
      ledger = faults.ledgerLost ? [] : rows;
      return { inserted: ledger.length };
    },
    principals: { owner: OWNER, reader: READER, tenant: TENANT },
    execution: (id) => claimed.push(id),
    pause: async () => {},
  };
  return { ports, claimed, reads, connectors };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

test("AC-1: CLI and MCP that identify the same successful execution pass", async () => {
  const state = world();
  const result = judge(READER_CASE, await exercise(READER_CASE, state.ports));
  expect(result.status, result.actual).toBe("passed");
  const { subject } = result.observation.setup;
  expect(state.claimed).toEqual([subject.execution_id, result.observation.setup.neighbour.execution_id]);
  expect(result.observation.cli).toMatchObject({ id: subject.execution_id, workflow_id: subject.workflow_id, status: "succeeded" });
  expect(result.observation.mcp).toMatchObject({ id: subject.execution_id, workflow_id: subject.workflow_id, status: "succeeded" });
  expect(result.observation.reader).toMatchObject({ http: 200, status: "succeeded" });
});

test("AC-1: a client that returns a different execution or workflow, or cannot read it, fails", async () => {
  expect((await verdict(READER_CASE, { cliShowsNeighbour: true })).actual).toContain("the CLI returned the neighbouring execution or workflow");
  expect((await verdict(READER_CASE, { mcpShowsOtherWorkflow: true })).actual).toContain("get_execution identified");
  expect((await verdict(READER_CASE, { cliGetFails: true })).actual).toContain("--json exited 1");
  expect((await verdict(READER_CASE, { hideGetExecution: true })).actual).toBe("the MCP session does not list get_execution");
});

test("AC-2: HTTP, MCP and CLI that agree with the formula pass", async () => {
  const state = world();
  const result = judge(USAGE_CASE, await exercise(USAGE_CASE, state.ports));
  expect(result.status, result.actual).toBe("passed");
  for (const surface of ["http", "cli", "mcp"]) {
    expect(result.observation.cached[surface]).toMatchObject({ amount: 1, cache_savings: 0.4, currency: "USD" });
    expect(result.observation.control[surface]).toMatchObject({ amount: 1.4, cache_savings: 0, currency: "USD" });
  }
  // The independent reader reads the HTTP report; the CLI and MCP are the owner's.
  expect(state.reads.filter((path) => path.startsWith("/v1/stats/llm"))).toHaveLength(2);
});

test("AC-2: a surface that disagrees with the formula or with the others fails", async () => {
  expect((await verdict(USAGE_CASE, { savingsIgnoreCache: true })).actual).toContain("HTTP reports the cached call at cost 1 with savings 0");
  expect((await verdict(USAGE_CASE, { cacheBilledAtFullPrice: true })).actual).toContain("at cost 1.4 with savings 0.4");
  expect((await verdict(USAGE_CASE, { cliRoundsSavings: true })).actual).toContain("CLI reports the cached call");
  expect((await verdict(USAGE_CASE, { mcpCostDiffers: true })).actual).toContain("MCP reports the cached call at cost 1.4");
  expect((await verdict(USAGE_CASE, { ledgerLost: true })).actual).toContain("the synthetic ledger holds");
});

test("AC-3: a promote_connector call that asks, waits and then promotes after one Cockpit confirmation passes", async () => {
  const state = world();
  const result = judge(PROMOTE_CASE, await exercise(PROMOTE_CASE, state.ports));
  expect(result.status, result.actual).toBe("passed");
  const seen = result.observation;
  expect(seen.envelope).toMatchObject({ status: "needs_confirm", tool: "promote_connector", approval_url: "[present]", approval_path: "/v1/tool-approvals/decide" });
  expect(seen.pending.production.ids).toEqual([]);
  expect(seen.pending.test.ids).toEqual([seen.connector.id]);
  expect(seen.after.production.ids).toHaveLength(1);
  expect(seen.audit.entries.filter((row) => row.action === "approval.granted")).toEqual([{ action: "approval.granted", actor_type: "user", actor_id: OWNER }]);
  // The approval link itself is never part of the observation.
  expect(JSON.stringify(seen)).not.toContain("skag_");
});

test("AC-3: promoting without asking, before the confirmation, or without a link or audit fails", async () => {
  expect((await verdict(PROMOTE_CASE, { promotesWithoutAsking: true })).actual).toContain("instead of asking for a confirmation");
  expect((await verdict(PROMOTE_CASE, { promotesBeforeConfirmation: true })).actual).toContain("before the confirmation the reader sees the connector");
  expect((await verdict(PROMOTE_CASE, { noApprovalLink: true })).actual).toContain("carries no approval link");
  expect((await verdict(PROMOTE_CASE, { pageWithoutForm: true })).actual).toContain("without the Allow once form");
  expect((await verdict(PROMOTE_CASE, { confirmDoesNothing: true })).actual).toContain("0 production connectors");
  expect((await verdict(PROMOTE_CASE, { auditNamesNobody: true })).actual).toContain("instead of one approval.granted by the owner");
});
