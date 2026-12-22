import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { exercise, expected, ids, judge, LIMIT_NAME, OVER_LIMIT } from "../cli/qa14481/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14481-cli";
const digest = (content) => createHash("sha256").update(content).digest("hex");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
    expect(journey(id).source.path).toBe("qa/cli/qa14481/cases.mjs");
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1..AC-4: the launcher suite runs local.sh and lists exactly the four journeys", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14481/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.cleanupReceipt).toBe(true);
});

test("AC-1/AC-2: the approved English criteria replace the German ones", () => {
  expect(journey(ids[0]).criteria).toEqual([
    "After the rename, the single-item read returns the original source ID with the new name. After a confirmed delete, the same read returns HTTP 404.",
  ]);
  expect(journey(ids[1]).criteria).toEqual([
    "Only the selected artifacts and their required dependency are imported. Cancelling installs nothing; a repeated import and a conflict do not overwrite local changes.",
  ]);
  expect(journey(ids[1]).persona).toBe("Workspace operator");
});

test("AC-4: the boundary names hold exactly 255 and 256 multibyte characters", () => {
  expect([...LIMIT_NAME]).toHaveLength(255);
  expect(LIMIT_NAME).toHaveLength(255);
  expect([...OVER_LIMIT]).toHaveLength(256);
  expect(Buffer.byteLength(LIMIT_NAME)).toBeGreaterThan(255);
});

// ---- In-memory Engines (source and target workspace) behind the CLI and HTTP ports ----

function engine(faults = {}) {
  const calls = [];
  const claimed = [];
  const disk = new Map();
  let sequence = 0;
  const next = (prefix) => `${prefix}_${++sequence}`;
  const json = (value) => JSON.stringify(value);
  const run = (stdout, callsMade = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls: callsMade });
  const ws = () => ({ sources: new Map(), files: new Map(), workflows: new Map(), executions: [], connectors: new Map(), skills: new Map(), drafts: new Map(), installs: [] });
  const spaces = { source: ws(), target: ws() };

  // ---- packages ----
  function exportPackage(space, args) {
    const category = args[args.indexOf("--category") + 1];
    const workflows = [...space.drafts.values()].filter((row) => faults.exportIgnoresCategory || row.category === category);
    const connectorIds = new Set(workflows.flatMap((row) => row.definition.steps.map((step) => step.connector_id).filter(Boolean)));
    const items = [
      ...workflows.map((row) => ({ kind: "workflow", key: row.definition.slug, definition: row.definition })),
      ...[...space.skills.values()].filter((row) => row.category === category).map((row) => ({ kind: "skill", key: row.title })),
      ...(faults.dropDependency ? [] : [...connectorIds].map((id) => ({ kind: "connector", key: `${space.connectors.get(id).slug}@dev`, ref: id }))),
    ];
    disk.set(args[args.indexOf("--out") + 1], json(items));
    return run(json({ sha256: "s" }));
  }
  function plan(space, items) {
    return items.map((item) => {
      const install = space.installs.flatMap((row) => row.items).find((row) => row.kind === item.kind && row.key === item.key);
      if (!install) return { kind: item.kind, key: item.key, action: "create" };
      if (item.kind === "workflow" && space.drafts.get(install.local_id).definition.name !== item.definition.name)
        return { kind: item.kind, key: item.key, action: "conflict" };
      return { kind: item.kind, key: item.key, action: "unchanged" };
    });
  }
  const summary = (rows) => ({ create: rows.filter((row) => row.action === "create").length, update: 0,
    unchanged: rows.filter((row) => row.action === "unchanged").length, conflict: rows.filter((row) => row.action === "conflict").length });
  function apply(space, items) {
    const created = [];
    const connectors = {};
    for (const item of items.filter((row) => row.kind === "connector")) {
      const id = next("con");
      space.connectors.set(id, { id, slug: item.key.replace("@dev", "") });
      connectors[item.ref] = id;
      created.push({ kind: "connector", key: item.key, local_id: id });
    }
    for (const item of items.filter((row) => row.kind !== "connector")) {
      const id = next(item.kind);
      if (item.kind === "workflow") {
        const definition = { ...item.definition, steps: item.definition.steps.map((step) => step.connector_id ? { ...step, connector_id: connectors[step.connector_id] ?? step.connector_id } : step) };
        space.workflows.set(id, { id, current_version_id: faults.importPublishes ? "v1" : null });
        space.drafts.set(id, { definition, version_id: next("dv") });
      } else space.skills.set(id, { id, status: "draft", title: item.key });
      created.push({ kind: item.kind, key: item.key, local_id: id });
    }
    const install = { id: next("inst"), items: created };
    space.installs.push(install);
    return install;
  }
  function importPackage(args, interactive) {
    const space = spaces.target;
    const items = JSON.parse(disk.get(args[2]));
    const rows = plan(space, items);
    const counts = summary(rows);
    if (interactive) {
      if (faults.cancelApplies) apply(space, items);
      return { exit: 0, prompted: !faults.noPrompt, transcript: "Apply this plan?", calls: [] };
    }
    const overwrite = faults.conflictOverwrites && counts.conflict > 0;
    if (counts.create === 0 && !overwrite && !faults.repeatApplies) return run(json({ plan: { summary: counts, items: rows }, result: null }));
    if (overwrite) {
      const local = space.installs[0].items.find((row) => row.kind === "workflow").local_id;
      space.drafts.set(local, { ...space.drafts.get(local), definition: { ...space.drafts.get(local).definition, name: items.find((row) => row.kind === "workflow").definition.name }, version_id: next("dv") });
      return run(json({ plan: { summary: counts, items: rows }, result: { summary: { create: 0, failed: 0 }, install_id: space.installs[0].id } }));
    }
    const install = apply(space, items.filter((item) => faults.repeatApplies || plan(space, [item])[0].action === "create"));
    return run(json({ plan: { summary: counts, items: rows }, result: { summary: { create: install.items.length, failed: 0 }, install_id: install.id } }));
  }

  // ---- CLI ----
  function cli(args, on = "source") {
    calls.push({ channel: "cli", on, args });
    const space = spaces[on];
    const [group, verb, ...rest] = args;
    if (group === "knowledge-sources" && verb === "create") {
      const id = next("ks");
      space.sources.set(id, { id, name: rest[rest.indexOf("--name") + 1] });
      return run(json(space.sources.get(id)));
    }
    if (group === "knowledge-sources" && verb === "patch") {
      const row = space.sources.get(rest[0]);
      const name = rest[rest.indexOf("--name") + 1];
      if (!faults.renameIgnored) row.name = name;
      if (faults.renameCopies) {
        const id = next("ks");
        space.sources.set(id, { id, name });
        row.name = rest[rest.indexOf("--name") + 1].replace(" (curated)", "");
      }
      return run(json({ ...row, name }));
    }
    if (group === "packages" && verb === "export") return exportPackage(space, args);
    if (group === "packages" && verb === "import") return importPackage(args, false);
    if (group === "workflows" && verb === "run") {
      const input = JSON.parse(rest[rest.indexOf("--input") + 1]);
      const post = (status) => [{ method: "POST", path: "/v1/executions", status }];
      if (typeof input.code !== "string" && !faults.acceptNumber) {
        if (faults.refusalRecorded) space.executions.push({ id: next("exe"), workflow_id: rest[0], status: "failed" });
        const code = faults.refusalCode ?? "input_schema_violation";
        return run("", post(400), 1, `error: ${code}: input does not match the schema`);
      }
      const id = next("exe");
      space.executions.push({ id, workflow_id: rest[0], status: "succeeded" });
      if (faults.retryTwice) space.executions.push({ id: next("exe"), workflow_id: rest[0], status: "succeeded" });
      const output = { accepted: faults.mangleUnicode ? { code: input.code.normalize("NFD").replace(/[^\x00-\x7f]/g, "?") } : input };
      return run(json({ execution_id: id, output }), post(200));
    }
    if (group === "files" && verb === "upload") {
      const id = next("fid");
      space.files.set(id, { id, filename: rest[0].split("/").at(-1), bytes: disk.get(rest[0]) });
      return run(json({ id }));
    }
    if (group === "files" && verb === "patch") {
      const row = space.files.get(rest[0]);
      const filename = rest[rest.indexOf("--filename") + 1];
      const limit = faults.limit ?? 255;
      const length = faults.countBytes ? Buffer.byteLength(filename) : [...filename].length;
      const patch = [{ method: "PATCH", path: `/v1/files/${row.id}`, status: length <= limit ? 200 : 400 }];
      if (length > limit) {
        if (faults.refusalKeepsName === false) row.filename = filename.slice(0, 10);
        if (faults.refusalTouchesBytes) row.bytes = "changed";
        return run(json({ code: faults.refusalCode ?? "bad_request", message: "filename too long" }), patch, 1);
      }
      row.filename = faults.truncate ? filename.slice(0, 200) : filename;
      return run(json(row), patch);
    }
    return run("", [], 1, "unknown command");
  }

  // ---- HTTP ----
  function http(path, { as, on = "source", method = "GET", body }) {
    calls.push({ channel: "http", on, path, as, method });
    const space = spaces[on];
    const route = path.split("?")[0];
    let match = route.match(/^\/v1\/knowledge-sources\/([^/]+)$/);
    if (match) {
      const row = space.sources.get(match[1]);
      if (method === "DELETE") {
        if (!row) return { status: 404, body: { code: "not_found" } };
        if (!faults.deleteIgnored) space.sources.delete(match[1]);
        return { status: 200, body: { deleted: true } };
      }
      return row ? { status: 200, body: { ...row } } : { status: 404, body: { code: "not_found" } };
    }
    if (route === "/v1/knowledge-sources") return { status: 200, body: { items: [...space.sources.values()] } };
    if (route === "/v1/workflows" && method === "POST") {
      const workflow = { id: next("wf"), name: body.name };
      space.workflows.set(workflow.id, workflow);
      return { status: 201, body: workflow };
    }
    if (route === "/v1/executions") {
      const id = new URLSearchParams(path.split("?")[1]).get("workflow_id");
      return { status: 200, body: { items: space.executions.filter((row) => row.workflow_id === id).map(({ id }) => ({ id })) } };
    }
    match = route.match(/^\/v1\/executions\/([^/]+)$/);
    if (match) {
      const row = space.executions.find((execution) => execution.id === match[1]);
      return row ? { status: 200, body: row } : { status: 404, body: { code: "not_found" } };
    }
    match = route.match(/^\/v1\/files\/([^/]+)(\/content)?$/);
    if (match) {
      const row = space.files.get(match[1]);
      if (!row) return { status: 404, body: { code: "not_found" } };
      return match[2] ? { status: 200, bytes: Buffer.from(row.bytes) } : { status: 200, body: { id: row.id, filename: row.filename } };
    }
    // ---- packages ----
    if (route === "/v1/connectors" && method === "POST") {
      const id = next("con");
      space.connectors.set(id, { id, slug: body.slug, category: body.category });
      return { status: 201, body: { id } };
    }
    if (route === "/v1/workflows/drafts") {
      const id = next("wf");
      space.drafts.set(id, { definition: body.definition, category: body.category, version_id: next("dv") });
      return { status: 201, body: { workflow_id: id } };
    }
    if (route === "/v1/skills" && method === "POST") {
      const id = next("skill");
      space.skills.set(id, { id, title: body.title, category: body.category, status: "draft" });
      return { status: 201, body: { id } };
    }
    const list = { "/v1/workflows": space.workflows, "/v1/connectors": space.connectors, "/v1/skills": space.skills };
    if (list[route]) return { status: 200, body: { items: [...list[route].values()].map(({ id }) => ({ id })) } };
    if (route === "/v1/packages/installs") return { status: 200, body: space.installs.map(({ id }) => ({ id })) };
    match = route.match(/^\/v1\/packages\/installs\/([^/]+)$/);
    if (match) {
      const install = space.installs.find((row) => row.id === match[1]);
      return { status: 200, body: { items: install.items.map((row) => ({ kind: row.kind, item_key: row.key, local_id: row.local_id })) } };
    }
    match = route.match(/^\/v1\/workflows\/([^/]+)\/draft$/);
    if (match) {
      const draft = space.drafts.get(match[1]);
      if (method === "PUT") {
        if (body.expected_draft_version_id !== draft.version_id) return { status: 409, body: { code: "conflict" } };
        space.drafts.set(match[1], { ...draft, definition: body.definition, version_id: next("dv") });
      }
      return { status: 200, body: { ...space.drafts.get(match[1]) } };
    }
    match = route.match(/^\/v1\/(workflows|connectors|skills)\/([^/]+)$/);
    if (match) return { status: 200, body: { ...list["/v1/" + match[1]].get(match[2]) } };
    return { status: 404, body: { code: "not_found" } };
  }

  const ports = {
    cli: async (args, options = {}) => cli(args, options.on),
    prompt: async (args, options = {}) => {
      calls.push({ channel: "terminal", on: options.on, args });
      return importPackage(args, true);
    },
    request: async (path, options = {}) => {
      const reply = http(path, options);
      if (reply.status >= 300) throw new Error(`${options.method ?? "GET"} ${path} HTTP ${reply.status}`);
      return reply.body;
    },
    probe: async (path, options = {}) => {
      const reply = http(path, options);
      return { status: reply.status, code: reply.body?.code ?? null, body: reply.body };
    },
    download: async (path, options = {}) => {
      const reply = http(path, options);
      return { status: reply.status, size: reply.bytes?.length ?? 0, sha256: reply.bytes ? digest(reply.bytes) : null };
    },
    file: (name, content) => {
      const path = `/cases/${name}`;
      disk.set(path, content);
      return path;
    },
    digest,
    execution: (id) => claimed.push(id),
  };
  return { calls, claimed, ports };
}

const verdict = async (index, faults) => judge(index, await exercise(index, engine(faults).ports));
const readers = (calls, method = "GET") => calls.filter((call) => call.channel === "http" && call.method === method);

// ---- AC-1: knowledge source lifecycle ----

test("AC-1: a rename that keeps the ID and a delete that ends in 404 passes", async () => {
  const { calls, ports } = engine();
  const row = judge(0, await exercise(0, ports));
  expect(row.status, row.actual).toBe("passed");
  expect(calls.filter((call) => call.channel === "cli").map((call) => call.args.slice(0, 2).join(" "))).toEqual([
    "knowledge-sources create", "knowledge-sources patch"]);
  // Every read is the separately invited reader's; the delete is the curator's supported HTTP call.
  expect(readers(calls).every((call) => call.as === "reader")).toBe(true);
  expect(readers(calls, "DELETE").map((call) => call.as)).toEqual(["owner"]);
});

test("AC-1: a rename the single-item read does not show fails", async () => {
  const row = await verdict(0, { renameIgnored: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("after the rename");
});

test("AC-1: a rename that creates a new source under another ID fails", async () => {
  expect((await verdict(0, { renameCopies: true })).actual).toContain("instead of");
});

test("AC-1: a source that stays readable after the confirmed delete fails", async () => {
  const row = await verdict(0, { deleteIgnored: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("instead of 404");
  expect(row.actual).toContain("still lists");
});

test("AC-1: a failing CLI create fails with its exit code", () => {
  const row = judge(0, { create: { exit: 1, stderr: "refused", calls: [], id: null } });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("exit 1");
});

// ---- AC-2: package transfer and reconciliation ----

test("AC-2: a selective package, a cancel that installs nothing and imports that keep the local edit pass", async () => {
  const { calls, ports } = engine();
  const row = judge(1, await exercise(1, ports));
  expect(row.status, row.actual).toBe("passed");
  expect(calls.filter((call) => call.channel === "cli").map((call) => `${call.on} ${call.args.slice(0, 2).join(" ")}`)).toEqual([
    "source packages export", "target packages import", "target packages import", "target packages import", "target packages import"]);
  expect(calls.find((call) => call.channel === "terminal").on).toBe("target");
  // The target is read back only by its own separately invited reader; the owner only edits the draft.
  const target = calls.filter((call) => call.channel === "http" && call.on === "target");
  expect(target.filter((call) => call.as === "owner").map((call) => call.path)).toEqual(expect.arrayContaining([expect.stringMatching(/\/draft$/)]));
  expect(target.filter((call) => call.method !== "GET").every((call) => call.as === "owner" && call.method === "PUT")).toBe(true);
});

test("AC-2: a cancel that installs the package fails", async () => {
  const row = await verdict(1, { cancelApplies: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("cancelling changed the target inventory");
});

test("AC-2: an import without the terminal confirmation fails", async () => {
  expect((await verdict(1, { noPrompt: true })).actual).toContain("never asked");
});

test("AC-2: a package with an unselected category fails", async () => {
  const row = await verdict(1, { exportIgnoresCategory: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("qa14481-zip-category-decoy");
});

test("AC-2: a package without the required connector fails", async () => {
  const row = await verdict(1, { dropDependency: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("connector");
});

test("AC-2: an import that overwrites the local edit on conflict fails", async () => {
  const row = await verdict(1, { conflictOverwrites: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("the conflicting import");
});

test("AC-2: a repeated import that installs again fails", async () => {
  const row = await verdict(1, { repeatApplies: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("the repeated import");
});

test("AC-2: an unpublished workflow that arrives published fails", async () => {
  expect((await verdict(1, { importPublishes: true })).actual).toContain("arrived published");
});

// ---- AC-3: wrong workflow input type ----

test("AC-3: a 400 input_schema_violation without an execution and one Unicode retry passes", async () => {
  const { calls, claimed, ports } = engine();
  const row = judge(2, await exercise(2, ports));
  expect(row.status, row.actual).toBe("passed");
  expect(claimed).toEqual([row.observation.retry.id]);
  expect(calls.filter((call) => call.channel === "cli").map((call) => JSON.parse(call.args.at(-1)))).toEqual([
    { code: 17 }, { code: "Delivery 0017 · 東京 ✓" }]);
  expect(readers(calls).every((call) => call.as === "reader")).toBe(true);
});

test("AC-3: a number accepted where text is required fails", async () => {
  const row = await verdict(2, { acceptNumber: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("instead of 400");
});

test("AC-3: a refusal that still records an execution fails", async () => {
  expect((await verdict(2, { refusalRecorded: true })).actual).toContain("the refused input left executions");
});

test("AC-3: a refusal with another error code fails", async () => {
  expect((await verdict(2, { refusalCode: "bad_request" })).actual).toContain("input_schema_violation");
});

test("AC-3: a retry that loses the Unicode text or runs twice fails", async () => {
  expect((await verdict(2, { mangleUnicode: true })).actual).toContain("Unicode input");
  expect((await verdict(2, { retryTwice: true })).actual).toContain("exactly the retry");
});

// ---- AC-4: file rename at the 255-character limit ----

test("AC-4: 255 multibyte characters saved and a 256-character bad_request that keeps name and bytes passes", async () => {
  const { calls, ports } = engine();
  const row = judge(3, await exercise(3, ports));
  expect(row.status, row.actual).toBe("passed");
  expect(readers(calls).every((call) => call.as === "reader")).toBe(true);
});

test("AC-4: a limit counted in bytes that refuses 255 multibyte characters fails", async () => {
  const row = await verdict(3, { countBytes: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("the 255-character rename");
});

test("AC-4: a 256-character name that is saved fails", async () => {
  expect((await verdict(3, { limit: 300 })).actual).toContain("256-character");
});

test("AC-4: a truncated name, a refusal that changes the name or bytes, or another error code fails", async () => {
  expect((await verdict(3, { truncate: true })).status).toBe("failed");
  expect((await verdict(3, { refusalKeepsName: false })).actual).toContain("after the 256-character attempt");
  expect((await verdict(3, { refusalTouchesBytes: true })).actual).toContain("after the 256-character attempt");
  expect((await verdict(3, { refusalCode: "validation_error" })).actual).toContain("without bad_request");
});
