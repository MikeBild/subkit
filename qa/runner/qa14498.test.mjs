import { expect, test } from "bun:test";
import {
  DEFINITION,
  FALLBACK,
  OUTPUT,
  REPORT,
  REVEALED,
  exercise,
  expected,
  ids,
  judge,
} from "../cli/qa14498/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14498-cli";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14498/cases.mjs");
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1/AC-2: the launcher suite runs local.sh and lists exactly the two journeys", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14498/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.cleanupReceipt).toBe(true);
});

test("AC-2: the workflow declares summary as Markdown and emits result_markdown as a competitor", () => {
  expect(DEFINITION.output_schema.properties.summary.contentMediaType).toBe("text/markdown");
  expect(DEFINITION.output_schema.properties.result_markdown.contentMediaType).toBeUndefined();
  expect(JSON.parse(DEFINITION.output_transform)).toEqual({ summary: REPORT, result_markdown: FALLBACK });
  expect(germanTextLines(REPORT)).toEqual([]);
});

// ---- In-memory Engine and CLI behind the ports ----

const OWNER = "00000000-0000-4000-8000-0000000000a1";
const OWNER_KEY = "00000000-0000-4000-8000-0000000000b1";
const OTHER = "00000000-0000-4000-8000-0000000000c1";

function world(faults = {}) {
  const items = new Map();
  const audit = [];
  const claimed = [];
  const executions = new Map();
  let sequence = 0;
  let clock = Date.parse("2026-12-26T12:00:00.000Z");
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const now = () => new Date((clock += 100)).toISOString();
  const run = (stdout, calls = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls });
  const record = (id) => {
    const entry = { id: uuid(), ts: now(), action: REVEALED, resource_id: id, actor_id: faults.wrongActor ? OTHER : OWNER,
      api_key_id: faults.wrongKey ? null : OWNER_KEY, result: "success" };
    audit.push(entry);
    return entry;
  };

  const cli = async (args, { input } = {}) => {
    const [group, verb, id] = args;
    if (group === "vault" && verb === "add") {
      const item = { id: uuid(), name: id, value: input.trim(), fields: ["token"] };
      items.set(item.id, item);
      const view = { id: item.id, name: item.name, fields: item.fields, ...(faults.addPrints ? { value: item.value } : {}) };
      return run(JSON.stringify(view), [{ method: "POST", path: "/v1/vault", status: 201 }]);
    }
    if (group === "vault" && verb === "reveal") {
      const item = items.get(id);
      const path = `/v1/vault/${id}/reveal`;
      if (!args.includes("--yes") && !faults.revealWithoutConfirmation) {
        if (faults.refusalAudits) record(id);
        return run("", faults.refusalCalls ? [{ method: "POST", path, status: 400 }] : [], 1, "error: add --yes to print the value");
      }
      record(id);
      if (faults.doubleAudit) record(id);
      return run(`${item.value}\n`, [{ method: "POST", path, status: 200 }]);
    }
    if (group === "workflows" && verb === "run") {
      const executionId = uuid();
      executions.set(executionId, { status: faults.runFails ? "failed" : "succeeded" });
      return run(JSON.stringify({ execution_id: executionId, output: faults.outputDropsFallback ? { summary: REPORT } : OUTPUT }),
        [{ method: "POST", path: "/v1/executions", status: 200 }]);
    }
    if (group === "executions" && verb === "result") {
      const markdown = faults.storesFallback || faults.cliShowsFallback ? FALLBACK : REPORT;
      return run(JSON.stringify({ result_markdown: markdown, result_markdown_truncated: false }));
    }
    throw new Error(`unexpected CLI ${args.join(" ")}`);
  };

  const request = async (path, { method = "GET" } = {}) => {
    if (method === "POST" && path === "/v1/workflows") return { id: "wf_1", current_version_id: "ver_1" };
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const probe = async (path) => {
    const [base, query] = path.split("?");
    if (base === "/v1/audit-log") {
      const id = new URLSearchParams(query).get("resource_id");
      return { status: 200, body: { items: audit.filter((entry) => entry.resource_id === id) } };
    }
    const vault = base.match(/^\/v1\/vault\/([^/]+)(\/activity)?$/);
    if (vault) {
      const item = items.get(vault[1]);
      if (vault[2]) {
        const rows = audit.filter((entry) => entry.resource_id === item.id)
          .map((entry) => ({ id: faults.activityDiffers ? uuid() : entry.id, at: entry.ts, action: entry.action, actor_id: entry.actor_id, result: entry.result }));
        return { status: 200, body: { items: rows } };
      }
      return { status: 200, body: { id: item.id, name: item.name, fields: item.fields, ...(faults.metadataDiscloses ? { metadata: { token: item.value } } : {}) } };
    }
    const execution = base.match(/^\/v1\/executions\/(.+)$/);
    if (execution) {
      const row = executions.get(execution[1]);
      return { status: 200, body: { status: row.status, result_markdown: faults.storesFallback ? FALLBACK : REPORT,
        result_markdown_truncated: Boolean(faults.truncated) } };
    }
    throw new Error(`unexpected probe ${path}`);
  };
  let secrets = 0;
  const ports = {
    cli,
    request,
    probe,
    session: async () => ({ id: "authority_1" }),
    secret: () => `qa14498-synthetic-secret-${++secrets}`,
    principals: { owner: OWNER, ownerKey: OWNER_KEY, reader: OTHER },
    now,
    execution: (id) => claimed.push(id),
  };
  return { ports, audit, claimed };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

test("AC-1: a masked secret, a refused unconfirmed reveal and one correlated confirmed reveal pass", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.refused).toMatchObject({ exit: 1, discloses: false, revealCalls: 0 });
  expect(result.observation.afterConfirmation.audit.entries).toHaveLength(1);
  expect(JSON.stringify(result.observation)).not.toContain("qa14498-synthetic-secret-1");
});

test("AC-1: a value disclosed by add or by the metadata fails", async () => {
  expect((await verdict(0, { addPrints: true })).actual).toContain("vault add printed the secret value");
  expect((await verdict(0, { metadataDiscloses: true })).actual).toContain("metadata over HTTP carries the secret value");
});

test("AC-1: a reveal without confirmation that discloses, calls the Engine or audits fails", async () => {
  const open = await verdict(0, { revealWithoutConfirmation: true });
  expect(open.status).toBe("failed");
  expect(open.actual).toContain("without --yes exited 0");
  expect(open.actual).toContain("without --yes printed the secret value");
  expect(open.actual).toContain("unconfirmed reveal added 1 reveal activity entries");
  expect((await verdict(0, { refusalCalls: true })).actual).toContain("sent 1 reveal requests");
  expect((await verdict(0, { refusalAudits: true })).actual).toContain("unconfirmed reveal added 1 reveal activity entries and 1 reveal audit entries");
});

test("AC-1: two reveal events for one confirmed reveal fail", async () => {
  const result = await verdict(0, { doubleAudit: true });
  expect(result.actual).toContain("item activity lists 2 reveals instead of exactly one");
  expect(result.actual).toContain("audit log holds 2 reveal entries");
});

test("AC-1: an event that is not correlated with the CLI caller fails", async () => {
  expect((await verdict(0, { wrongActor: true })).actual).toContain("instead of the CLI caller");
  expect((await verdict(0, { wrongKey: true })).actual).toContain("instead of the CLI caller's key");
  expect((await verdict(0, { activityDiffers: true })).actual).toContain("are not the same event");
});

test("AC-2: the declared field stored as the report, seen by CLI and reader, passes and claims the run", async () => {
  const state = world();
  const result = judge(1, await exercise(1, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.claimed).toEqual([result.observation.run.executionId]);
  expect(result.observation.stored).toMatchObject({ execution: "succeeded", result_markdown: REPORT, truncated: false });
});

test("AC-2: a stored report that is the result_markdown fallback fails", async () => {
  const result = await verdict(1, { storesFallback: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("the stored report is the result_markdown fallback instead of the declared summary field");
});

test("AC-2: a CLI that shows the fallback, a truncated report or a failed run fails", async () => {
  expect((await verdict(1, { cliShowsFallback: true })).actual).toContain("executions result --json shows the result_markdown fallback");
  expect((await verdict(1, { truncated: true })).actual).toContain("result_markdown_truncated true");
  expect((await verdict(1, { runFails: true })).actual).toContain("reads the run as failed");
});

test("AC-2: a run whose output lacks the competing field proves nothing", async () => {
  const result = await verdict(1, { outputDropsFallback: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("instead of both the declared summary and result_markdown");
});
