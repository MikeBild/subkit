import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  CUT_AFTER,
  FIXED_SLUG,
  GENERATED,
  INPUT,
  PREVIOUS,
  REFRESHED,
  exercise,
  expected,
  ids,
  judge,
  outputFiles,
} from "../cli/qa14497/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14497-cli";
const digest = (content) => createHash("sha256").update(content).digest("hex");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14497/cases.mjs");
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1..AC-3: the launcher suite runs local.sh and lists exactly the three journeys", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14497/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.cleanupReceipt).toBe(true);
});

test("AC-2: the translated journey keeps its meaning", () => {
  const result = journey(ids[1]);
  expect(result.goal).toBe("Distinguish the generated workflow result file from the uploaded input attachment through the CLI");
  expect(result.persona).toBe("Workspace member retrieving a generated workflow file");
});

test("AC-2: the Output files section of executions get is parsed into file ids", () => {
  const stdout = `{"id":"e","input":{"attachment":{"$file":"fid_00000000-0000-4000-8000-000000000001"}}}

Output files:
  fid_00000000-0000-4000-8000-000000000002 (receipt.csv, 37 B) — subkit files download fid_00000000-0000-4000-8000-000000000002
`;
  expect(outputFiles(stdout)).toEqual(["fid_00000000-0000-4000-8000-000000000002"]);
  expect(outputFiles('{"id":"e"}\n')).toEqual([]);
});

// ---- In-memory Engine, CLI, receiver and local disk behind the ports ----

function world(faults = {}) {
  const workflows = new Map();
  const files = new Map();
  const executions = new Map();
  const disk = new Map();
  const received = [];
  const claimed = [];
  let sequence = 0;
  let interrupted = false;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const run = (stdout, calls = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls });
  const option = (args, name) => args[args.indexOf(name) + 1];

  const cli = async (args, { as = "owner", cut = null } = {}) => {
    const [group, verb, ...rest] = args;
    if (group === "workflows" && verb === "create") {
      const definition = JSON.parse(disk.get(option(args, "--file")).toString());
      const refuse = (code) => run(JSON.stringify({ code, message: "refused" }), [{ method: "POST", path: "/v1/workflows", status: 403 }], 2);
      if (definition.id && as === "member" && !faults.memberMayChooseId) {
        if (faults.refusalTakesSlug) workflows.set(uuid(), { id: "leaked", slug: definition.slug });
        return refuse(faults.refusalWrongCode ? "validation_failed" : "forbidden");
      }
      if (!definition.id && as === "member" && faults.memberCannotCreate) return refuse("forbidden");
      if (definition.id && as === "owner" && faults.adminRefused) return refuse("forbidden");
      const id = definition.id && !(as === "owner" && faults.adminIgnoresId) ? definition.id : uuid();
      if (workflows.has(id)) return run(JSON.stringify({ code: "conflict" }), [{ method: "POST", path: "/v1/workflows", status: 409 }], 2);
      workflows.set(id, { id, slug: definition.slug });
      return run(JSON.stringify({ id, slug: definition.slug }), [{ method: "POST", path: "/v1/workflows", status: 201 }]);
    }
    if (group === "files" && verb === "upload") {
      const id = `fid_${uuid()}`;
      files.set(id, disk.get(rest[0]));
      return run(JSON.stringify({ id }), [{ method: "POST", path: "/v1/files/inline", status: 201 }]);
    }
    if (group === "files" && verb === "replace") {
      files.set(rest[0], disk.get(rest[1]));
      return run(JSON.stringify({ id: rest[0] }), [{ method: "POST", path: `/v1/files/${rest[0]}/replace`, status: 200 }]);
    }
    if (group === "workflows" && verb === "run") {
      const input = JSON.parse(option(args, "--input"));
      const inputId = input.attachment.$file;
      const sent = files.get(inputId);
      received.push({ method: "POST", path: "/artifact", size: sent.length, sha256: digest(sent) });
      const produced = `fid_${uuid()}`;
      files.set(produced, GENERATED);
      const executionId = uuid();
      executions.set(executionId, { id: executionId, status: faults.executionFails ? "failed" : "succeeded", input, produced, inputId });
      return run(JSON.stringify({ execution_id: executionId }), [{ method: "POST", path: "/v1/executions", status: 200 }]);
    }
    if (group === "executions" && verb === "get") {
      const execution = executions.get(rest[0]);
      const listed = faults.noOutputFiles ? [] : [execution.produced, ...(faults.inputListed ? [execution.inputId] : [])];
      const section = listed.length
        ? `\nOutput files:\n${listed.map((id) => `  ${id} (file, 1 B) — subkit files download ${id}`).join("\n")}\n`
        : "";
      return run(JSON.stringify({ id: execution.id, input: execution.input }, null, 2) + section);
    }
    if (group === "files" && verb === "download") {
      const id = rest[0];
      const destination = option(args, "--output");
      const isResult = [...executions.values()].some((row) => row.produced === id);
      const content = isResult && faults.wrongResultBytes ? INPUT : files.get(id);
      const contentCall = { method: "GET", path: `/v1/files/${id}/content`, status: 200 };
      const calls = [{ method: "GET", path: `/v1/files/${id}`, status: 200 }, contentCall];
      if (cut && cut.path === contentCall.path && !faults.notInterrupted) {
        interrupted = true;
        contentCall.cut = { sent: cut.after, total: content.length };
        if (faults.truncatesLocal) disk.set(destination, content.subarray(0, cut.after));
        if (faults.removesLocal) disk.delete(destination);
        return run("", calls, faults.reportsSuccess ? 0 : 1, faults.reportsSuccess ? "" : "error: ECONNRESET");
      }
      if (interrupted && faults.retryFails) return run("", calls, 1, "error: download failed");
      disk.set(destination, content);
      return run(`downloaded -> ${destination}\n`, calls);
    }
    throw new Error(`unexpected CLI ${args.join(" ")}`);
  };

  const request = async (path, { method = "GET", body } = {}) => {
    if (method === "POST" && path === "/v1/connectors") return { id: "con_1", ...body };
    if (method === "POST" && path === "/v1/workflows") return { id: "wf_result", current_version_id: "ver_1", ...body };
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    if (path.startsWith("/v1/workflows?q=")) {
      const slug = decodeURIComponent(path.slice("/v1/workflows?q=".length).split("&")[0]);
      return { items: [...workflows.values()].filter((row) => row.slug.includes(slug)) };
    }
    if (path.startsWith("/v1/executions/")) {
      const execution = executions.get(path.slice("/v1/executions/".length));
      return { status: execution.status, input: faults.inputForgotten ? {} : execution.input };
    }
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const probe = async (path) => {
    const row = workflows.get(path.slice("/v1/workflows/".length));
    return row ? { status: 200, body: row } : { status: 404, body: { code: "not_found" } };
  };
  const content = async (path) => {
    const bytes = files.get(path.split("/")[3]);
    return bytes ? { status: 200, size: bytes.length, sha256: digest(bytes) } : { status: 404, size: 0, sha256: null };
  };
  const ports = {
    cli,
    request,
    probe,
    content,
    session: async () => ({ id: "authority_1" }),
    receiver: { url: "http://127.0.0.1:39999", received },
    file: (name, bytes) => {
      disk.set(`/case/${name}`, Buffer.from(bytes));
      return `/case/${name}`;
    },
    path: (name) => `/case/${name}`,
    read: (path) => disk.get(path) ?? null,
    list: (path) => [...disk.keys()].filter((key) => key.startsWith(`${path}/`)).map((key) => key.slice(path.length + 1)).sort(),
    digest,
    uuid,
    execution: (id) => claimed.push(id),
  };
  return { ports, workflows, claimed, disk };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

test("AC-1: a member refused for a chosen ID and an administrator creating exactly that ID passes", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.refused).toMatchObject({ status: 403, code: "forbidden" });
  expect(result.observation.afterRefusal).toEqual({ byId: { status: 404, id: null, slug: null }, slugIds: [] });
  expect(state.workflows.get(result.observation.fixed)).toEqual({ id: result.observation.fixed, slug: FIXED_SLUG });
});

test("AC-1: a member who may choose the ID fails, and the administrator then cannot have it", async () => {
  const result = await verdict(0, { memberMayChooseId: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("answered HTTP 201 instead of 403");
  expect(result.actual).toContain("read the chosen ID with HTTP 200 instead of 404");
  expect(result.actual).toContain("administrator's workflows create with the chosen ID answered HTTP 409");
});

test("AC-1: a refusal with another code or one that still uses the slug fails", async () => {
  expect((await verdict(0, { refusalWrongCode: true })).actual).toContain('code "validation_failed" instead of forbidden');
  expect((await verdict(0, { refusalTakesSlug: true })).actual).toContain(`slug ${FIXED_SLUG} was already used`);
});

test("AC-1: a member who cannot create an ordinary workflow fails", async () => {
  expect((await verdict(0, { memberCannotCreate: true })).actual).toContain("ordinary workflows create answered HTTP 403");
});

test("AC-1: an administrator refused or given another ID fails", async () => {
  expect((await verdict(0, { adminRefused: true })).actual).toContain("administrator's workflows create with the chosen ID answered HTTP 403");
  const ignored = await verdict(0, { adminIgnoresId: true });
  expect(ignored.status).toBe("failed");
  expect(ignored.actual).toContain("instead of the chosen");
});

test("AC-2: Output files listing only the generated receipt, downloaded intact, passes and claims the run", async () => {
  const state = world();
  const result = judge(1, await exercise(1, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.claimed).toEqual([result.observation.run.executionId]);
  expect(result.observation.download.disk).toEqual({ size: GENERATED.length, sha256: digest(GENERATED) });
  expect(result.observation.received[0].sha256).toBe(digest(INPUT));
});

test("AC-2: Output files that list the uploaded input fail", async () => {
  const result = await verdict(1, { inputListed: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("lists the uploaded input");
});

test("AC-2: no Output files section, or a download with the input's bytes, fails", async () => {
  expect((await verdict(1, { noOutputFiles: true })).actual).toContain("lists 0 generated files");
  expect((await verdict(1, { wrongResultBytes: true })).actual).toContain("files download wrote");
});

test("AC-2: a failed execution or one that no longer references the input fails", async () => {
  expect((await verdict(1, { executionFails: true })).actual).toContain("reads the execution as failed");
  expect((await verdict(1, { inputForgotten: true })).actual).toContain("does not reference the uploaded attachment");
});

test("AC-3: an interrupted refresh that keeps the complete copy, then a healthy refresh, passes", async () => {
  const state = world();
  const result = judge(2, await exercise(2, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.interrupted.content.cut).toEqual({ sent: CUT_AFTER, total: REFRESHED.length });
  expect(result.observation.interrupted.disk).toEqual({ size: PREVIOUS.length, sha256: digest(PREVIOUS) });
  expect(state.disk.get("/case/local/approved-export.txt")).toEqual(REFRESHED);
});

test("AC-3: a truncated or removed local export fails", async () => {
  const truncated = await verdict(2, { truncatesLocal: true });
  expect(truncated.status).toBe("failed");
  expect(truncated.actual).toContain(`holds {"size":${CUT_AFTER}`);
  expect((await verdict(2, { removesLocal: true })).actual).toContain("local export holds null");
});

test("AC-3: an interrupted refresh reported as success fails", async () => {
  expect((await verdict(2, { reportsSuccess: true })).actual).toContain("interrupted connection exited 0");
});

test("AC-3: a failing healthy refresh fails, and a refresh that was never interrupted proves nothing", async () => {
  expect((await verdict(2, { retryFails: true })).actual).toContain("healthy refresh wrote");
  const uncut = await verdict(2, { notInterrupted: true });
  expect(uncut.status).toBe("failed");
  expect(uncut.actual).toContain("the refresh was not interrupted");
});
