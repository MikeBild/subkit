import { expect, test } from "bun:test";
import {
  CONNECTOR_NAME,
  CONNECTOR_RENAMED,
  CONNECTOR_SLUG,
  DRAFT_NAME,
  DRAFT_SLUG,
  MARKER,
  PATH_AFTER,
  PATH_BEFORE,
  REFUSED_SLUG,
  TARGET_A,
  TARGET_B,
  exercise,
  expected,
  ids,
  installerDefault,
  judge,
  manifestEntry,
} from "../cli/qa14500/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14500-cli";

test("AC-1..AC-5: the four journeys are automated in the launcher suite that --only selects", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14500/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
  for (const [index, id] of ids.entries()) {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).surface).toBe("cli");
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14500/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  }
});

test("Rules: the four journey texts are English", () => {
  for (const id of ids) expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
});

test("AC-1: the connector journey keeps the approved English criterion", () => {
  const row = journey("connector-cli-maintain-saved-metadata");
  expect(row.persona).toBe("Connector administrator");
  expect(row.given).toBe("Isolated metadata check. The egress policy allows no delivery.");
  expect(row.action).toBe("Create a connector without a delivery test, rename it, and change its target and its check path.");
  expect(row.criteria).toEqual(["An independent read shows the requested changes and all other metadata unchanged."]);
});

// ---- In-memory Engine and CLI behind the ports ----

const BASE = "http://127.0.0.1:4100";
const VERSION = "14.19.0";
const CLI_SHA = "b".repeat(64);
const MANIFEST = `${"a".repeat(64)}  engine_linux_x64\n${CLI_SHA}  subkit-linux-x64\n`;
const installer = (version, download) =>
  `#!/usr/bin/env bash\nSUBKIT_VERSION="\${SUBKIT_VERSION:-${version}}"\nSUBKIT_DOWNLOAD_URL="\${SUBKIT_DOWNLOAD_URL:-${download}}"\nSUBKIT_ENGINE_URL="\${SUBKIT_ENGINE_URL:-${BASE}}"\n`;

function world(faults = {}) {
  const connectors = new Map();
  const workflows = new Map();
  const executions = [];
  const claimed = [];
  const approvals = [];
  const files = new Map();
  const cliCalls = [];
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const run = (stdout, exit = 0, stderr = "") => ({ exit, stdout, stderr, calls: [] });
  const connectorBody = (row) => ({
    id: row.id, display_name: row.name, slug: row.slug, driver: row.driver, base_url: row.base_url, auth_type: row.auth_type,
    environment: row.environment, description: row.description, config: structuredClone(row.config),
  });
  const execute = (source, request_source, workflow_id = null) => {
    const row = { id: uuid(), workflow_id, source, request_source: faults.everyRunIsCli ? "cli" : request_source, status: "succeeded",
      output: { marker: MARKER } };
    executions.push(row);
    return row;
  };

  const cli = async (args, { as = "owner" } = {}) => {
    cliCalls.push({ args, as });
    const [group, verb, target] = args;
    const flag = (name) => args[args.indexOf(name) + 1];
    if (group === "--version") return faults.cliVersion ? run(`${faults.cliVersion}\n`) : run(`${VERSION}\n`);
    if (group === "connectors" && verb === "create") {
      const body = files.get(flag("--file"));
      if (!args.includes("--skip-checks") && !faults.egressAllowsDelivery) return run(JSON.stringify({ ok: false }), 64);
      if (faults.createRefused) return run("", 1, "error: validation failed");
      const row = { id: uuid(), ...structuredClone(body) };
      if (faults.createDropsDescription) row.description = null;
      connectors.set(row.id, row);
      return run(JSON.stringify(connectorBody(row)));
    }
    if (group === "connectors" && verb === "patch") {
      const row = connectors.get(target);
      if (args.includes("--name")) {
        if (faults.renameRefused) return run("", 1, "error: forbidden");
        row.name = faults.renameIgnored ? row.name : flag("--name");
        if (faults.renameChangesSlug) row.slug = "synthetic-dispatch-relay";
      } else {
        const partial = files.get(flag("--file"));
        if (partial.base_url) {
          row.base_url = faults.targetIgnored ? row.base_url : partial.base_url;
          if (faults.targetResetsCheckPath) row.config = { probe_endpoint: { method: "GET", path: "/", expected_status: [200, 299] } };
        }
        if (partial.config) {
          row.config = faults.checkPathDropsMethod ? { probe_endpoint: { path: partial.config.probe_endpoint.path } } : structuredClone(partial.config);
          if (faults.checkPathResetsTarget) row.base_url = TARGET_A;
          if (faults.checkPathChangesAuth) row.auth_type = "bearer";
        }
      }
      return run(JSON.stringify(connectorBody(row)));
    }
    if (group === "connectors" && verb === "get") {
      expect(as).toBe("reader");
      if (faults.readerCliRefused) return run("", 1, "error: forbidden");
      const body = connectorBody(connectors.get(target));
      if (faults.readerCliStale && body.display_name === CONNECTOR_RENAMED) body.display_name = CONNECTOR_NAME;
      return run(JSON.stringify(body));
    }
    if (group === "workflows" && verb === "run" && args.includes("--draft")) {
      if (faults.draftRefused) return run("", 1, "error: draft runs need approval");
      const definition = files.get(flag("--draft"));
      let workflow = null;
      if (faults.draftSavesDefinition) {
        workflow = { id: uuid(), name: definition.name, slug: definition.slug };
        workflows.set(workflow.id, workflow);
      }
      const row = execute("draft", "cli", faults.draftLinksWorkflow ? [...workflows.keys()][0] : workflow?.id ?? null);
      if (faults.draftFails) row.status = "failed";
      return run(JSON.stringify({ execution_id: row.id, status: row.status, output: faults.draftLosesOutput ? null : row.output, environment: "dev" }));
    }
    if (group === "workflows" && verb === "run") {
      if (faults.cliRunRefused) return run("", 1, "error: no execution authority");
      const row = execute("saved", "cli", target);
      return run(JSON.stringify({ execution_id: row.id, status: row.status, environment: "dev" }));
    }
    if (group === "executions" && verb === "get") {
      const row = executions.find((execution) => execution.id === target);
      if (faults.cliGetFails) return run("", 1, "error: not found");
      return run(JSON.stringify({ id: row.id, status: row.status, workflow_id: row.workflow_id }));
    }
    if (group === "executions" && verb === "list") {
      expect(as).toBe("reader");
      const source = flag("--source");
      const rows = faults.cliListIgnoresSource ? executions : executions.filter((row) => row.request_source === source);
      return run(JSON.stringify(rows.map((row) => ({ id: row.id, workflow_id: row.workflow_id }))));
    }
    throw new Error(`unexpected CLI ${args.join(" ")}`);
  };

  const request = async (path, { method = "GET", body } = {}) => {
    if (method === "POST" && path === "/v1/workflows") {
      const workflow = { id: uuid(), current_version_id: uuid(), name: body.name, slug: body.slug };
      workflows.set(workflow.id, workflow);
      return { id: workflow.id, current_version_id: workflow.current_version_id, name: workflow.name, slug: workflow.slug };
    }
    if (path.includes("/authority-preview")) return { digest: "sha256:manifest", suggested_bounds: { valid_from: "a", valid_until: "b" } };
    if (method === "POST" && path === "/v1/executions") {
      if (faults.apiRunRefused) throw new Error("POST /v1/executions HTTP 403 forbidden");
      const row = execute("saved", "api", body.workflow_id);
      return { execution_id: row.id, status: row.status };
    }
    throw new Error(`unexpected HTTP ${method} ${path}`);
  };
  const probe = async (path, { as } = {}) => {
    expect(as).toBe("reader");
    const [base, query] = path.split("?");
    const params = new URLSearchParams(query);
    if (base === "/v1/connectors") return { status: 200, body: { items: [...connectors.values()].map(connectorBody) } };
    const connector = base.match(/^\/v1\/connectors\/(.+)$/);
    if (connector) {
      const body = connectorBody(connectors.get(connector[1]));
      if (faults.httpReadDiffers) body.description = "something else";
      return { status: 200, body };
    }
    if (base === "/v1/workflows") {
      if (faults.inventoryForbidden) return { status: 403, body: { code: "forbidden" } };
      const q = params.get("q")?.toLowerCase();
      const rows = [...workflows.values()].filter((row) => !q || row.name.toLowerCase().includes(q) || row.slug.includes(q));
      return { status: 200, body: { items: rows.map((row) => ({ id: row.id, name: row.name, slug: row.slug })) } };
    }
    if (base === "/v1/executions") {
      if (faults.historyForbidden) return { status: 403, body: { code: "forbidden" } };
      const rows = executions.filter((row) =>
        (!params.get("workflow_id") || row.workflow_id === params.get("workflow_id")) &&
        (faults.historyIgnoresSource || !params.get("request_source") || row.request_source === params.get("request_source")));
      return { status: 200, body: { items: rows.map((row) => ({ id: row.id, workflow_id: row.workflow_id })) } };
    }
    const execution = base.match(/^\/v1\/executions\/(.+)$/);
    if (execution) {
      const row = executions.find((candidate) => candidate.id === execution[1]);
      if (!row || faults.executionNotReopened) return { status: 404, body: { code: "not_found" } };
      return { status: 200, body: { id: row.id, status: row.status, workflow_id: row.workflow_id,
        request_source: faults.detailLosesSource ? "unknown" : row.request_source } };
    }
    throw new Error(`unexpected probe ${path}`);
  };
  const publicGet = async (path) => {
    const text = {
      "/install": installer(faults.installerVersion ?? VERSION, faults.installerDownload ?? `${BASE}/install`),
      "/health": JSON.stringify({ status: "ok", version: faults.servingVersion ?? VERSION }),
      "/install/SHA256SUMS": faults.bundleManifest ?? MANIFEST,
    }[path];
    if (path === "/install/subkit-linux-x64")
      return faults.bundleMissing ? { status: 404, contentType: "text/plain", bytes: 10, sha256: "0".repeat(64), text: "not bundled" }
        : { status: 200, contentType: "application/octet-stream", bytes: 1000, sha256: faults.bundleBinarySha ?? CLI_SHA, text: null };
    if (text === undefined) throw new Error(`unexpected public GET ${path}`);
    const contentType = path === "/install" ? faults.installerType ?? "text/x-shellscript; charset=utf-8" : "text/plain";
    return { status: 200, contentType, bytes: text.length, sha256: "c".repeat(64), text };
  };
  const ports = {
    cli,
    request,
    probe,
    publicGet,
    base: BASE,
    verified: { tag: `v${VERSION}`, version: VERSION, manifest: MANIFEST, cliSha256: CLI_SHA },
    file: (name, value) => { const path = `/cases/${name}`; files.set(path, structuredClone(value)); return path; },
    session: async (path, { body }) => { approvals.push({ path, max_runs: body.max_runs }); return { id: "authority" }; },
    principals: { owner: "owner", ownerKey: "key", reader: "reader" },
    now: () => "2026-12-28T12:00:00.000Z",
    execution: (executionId) => claimed.push(executionId),
  };
  return { ports, claimed, approvals, executions, connectors, workflows, cliCalls };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

// ---- AC-1 connector-cli-maintain-saved-metadata ----

test("AC-1: changes read back independently with the other metadata unchanged pass", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  const { refused, initial, final, http } = result.observation;
  expect(refused.exit).toBe(64);
  expect(refused.list.slugs).not.toContain(REFUSED_SLUG);
  expect(initial.view).toMatchObject({ name: CONNECTOR_NAME, slug: CONNECTOR_SLUG, base_url: TARGET_A, probe_path: PATH_BEFORE });
  expect(final.view).toMatchObject({ name: CONNECTOR_RENAMED, slug: CONNECTOR_SLUG, base_url: TARGET_B, probe_path: PATH_AFTER });
  expect(http.view).toEqual(final.view);
  // Every read is the reader's own CLI; every change is the owner's.
  const reads = state.cliCalls.filter(({ args }) => args[1] === "get");
  expect(reads.length).toBe(4);
  expect(reads.every(({ as }) => as === "reader")).toBe(true);
  expect(state.cliCalls.filter(({ args }) => ["create", "patch"].includes(args[1])).every(({ as }) => as === "owner")).toBe(true);
  expect(state.cliCalls.find(({ args }) => args.includes("--skip-checks"))).toBeTruthy();
});

test("AC-1: a change that is not saved fails", async () => {
  expect((await verdict(0, { renameIgnored: true })).actual).toContain(`after the rename the reader read name ${JSON.stringify(CONNECTOR_NAME)}`);
  expect((await verdict(0, { targetIgnored: true })).actual).toContain(`after the target change the reader read base_url ${JSON.stringify(TARGET_A)}`);
  expect((await verdict(0, { readerCliStale: true })).actual).toContain("the reader read name");
});

test("AC-1: a change that also alters other metadata fails", async () => {
  expect((await verdict(0, { renameChangesSlug: true })).actual).toContain("the rename changed slug");
  expect((await verdict(0, { targetResetsCheckPath: true })).actual).toContain("the target change changed probe_path");
  expect((await verdict(0, { checkPathResetsTarget: true })).actual).toContain("the check path change changed base_url");
  expect((await verdict(0, { checkPathChangesAuth: true })).actual).toContain("the check path change changed auth_type");
  expect((await verdict(0, { checkPathDropsMethod: true })).actual).toContain("the check path change changed probe_method");
  expect((await verdict(0, { createDropsDescription: true })).actual).toContain("after create the reader read description null");
  expect((await verdict(0, { httpReadDiffers: true })).actual).toContain("over HTTP the reader read");
});

test("AC-1: a refused step, an unreadable connector or a delivering egress policy fails", async () => {
  expect((await verdict(0, { createRefused: true })).actual).toContain("connectors create --skip-checks exited 1");
  expect((await verdict(0, { renameRefused: true })).actual).toContain("connectors patch --name exited 1");
  expect((await verdict(0, { readerCliRefused: true })).actual).toContain("the reader's connectors get after create exited 1");
  const delivering = await verdict(0, { egressAllowsDelivery: true });
  expect(delivering.actual).toContain("connectors create without --skip-checks exited 0");
  expect(delivering.actual).toContain(`the refused checked create still saved connector ${REFUSED_SLUG}`);
});

// ---- AC-2 engine-installer-linux-pin-matches-signed-cli-version ----

test("AC-2: the installer defaults and the bundle that match the verified CLI pass", async () => {
  const result = await verdict(1);
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.installer).toMatchObject({ version: VERSION, download: `${BASE}/install` });
  expect(result.observation.cli.version).toBe(VERSION);
});

test("AC-2: installer defaults that differ from the serving release or the configured bundle fail", async () => {
  expect((await verdict(1, { installerVersion: "latest" })).actual).toContain('defaults SUBKIT_VERSION to "latest" instead of the serving release');
  expect((await verdict(1, { installerDownload: "" })).actual).toContain("defaults SUBKIT_DOWNLOAD_URL to \"\" instead of the configured Engine bundle");
  expect((await verdict(1, { servingVersion: "14.18.0", installerVersion: "14.18.0" })).actual).toContain("instead of the pinned release");
  expect((await verdict(1, { installerType: "text/plain" })).actual).toContain("instead of text/x-shellscript");
});

test("AC-2: a bundle or a CLI version that does not match the verified CLI fails", async () => {
  expect((await verdict(1, { bundleMissing: true })).actual).toContain("GET /install/subkit-linux-x64 answered HTTP 404");
  expect((await verdict(1, { bundleBinarySha: "d".repeat(64) })).actual).toContain("instead of the verified CLI");
  expect((await verdict(1, { bundleManifest: "tampered\n" })).actual).toContain("differs from the signed manifest");
  expect((await verdict(1, { cliVersion: "14.18.0" })).actual).toContain('the verified CLI reports version "14.18.0", the installer pins "14.19.0"');
});

test("AC-2: the installer defaults are read from the exact default lines", () => {
  const script = installer("14.19.0", `${BASE}/install`);
  expect(installerDefault(script, "SUBKIT_VERSION")).toBe("14.19.0");
  expect(installerDefault(script, "SUBKIT_DOWNLOAD_URL")).toBe(`${BASE}/install`);
  expect(installerDefault('echo "${SUBKIT_VERSION:-1.0.0}"', "SUBKIT_VERSION")).toBeNull();
  expect(manifestEntry(MANIFEST, "subkit-linux-x64")).toBe(CLI_SHA);
  expect(manifestEntry(MANIFEST, "subkit-darwin-arm64")).toBeNull();
});

// ---- AC-3 execution-draft-run-leaves-saved-workflow-inventory-untouched ----

test("AC-3: a completed draft that reopens and leaves the inventory untouched passes", async () => {
  const state = world();
  const result = judge(2, await exercise(2, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(state.claimed).toEqual([result.observation.run.executionId]);
  expect(result.observation.before.ids).toEqual([result.observation.saved]);
  expect(result.observation.after.ids).toEqual(result.observation.before.ids);
  const draft = state.cliCalls.find(({ args }) => args.includes("--draft"));
  expect(draft.args).toEqual(expect.arrayContaining(["workflows", "run", "--environment", "dev"]));
});

test("AC-3: a draft that is saved to or linked with the inventory fails", async () => {
  const saved = await verdict(2, { draftSavesDefinition: true });
  expect(saved.actual).toContain("the saved inventory changed");
  expect(saved.actual).toContain("by the draft's name or slug");
  expect(saved.actual).toContain("belongs to saved workflow");
  expect((await verdict(2, { draftLinksWorkflow: true })).actual).toContain("the reopened draft execution belongs to saved workflow");
});

test("AC-3: a draft that does not complete or cannot be reopened fails", async () => {
  expect((await verdict(2, { draftFails: true })).actual).toContain('answered status "failed" instead of succeeded');
  expect((await verdict(2, { draftLosesOutput: true })).actual).toContain("instead of the draft's marker");
  expect((await verdict(2, { executionNotReopened: true })).actual).toContain("as HTTP 404");
  expect((await verdict(2, { cliGetFails: true })).actual).toContain("--json exited 1");
  expect((await verdict(2, { detailLosesSource: true })).actual).toContain('records request source "unknown" instead of cli');
  expect((await verdict(2, { draftRefused: true })).actual).toContain("workflows run --draft exited 1 without an execution ID: error: draft runs need approval");
  expect((await verdict(2, { inventoryForbidden: true })).actual).toContain("as HTTP [403,403,403]");
});

// ---- AC-4 execution-history-preserves-original-start-channel ----

test("AC-4: a history that keeps and separates the CLI and API channels passes", async () => {
  const state = world();
  const result = judge(3, await exercise(3, state.ports));
  expect(result.status, result.actual).toBe("passed");
  const { runs, history } = result.observation;
  expect(state.claimed).toEqual([runs.api.executionId, runs.cli.executionId, runs.neighbour.executionId]);
  expect(state.approvals.map((row) => row.max_runs)).toEqual([2, 1]);
  expect(history.cli.ids).toEqual([runs.cli.executionId]);
  expect(history.api.ids).toEqual([runs.api.executionId]);
});

test("AC-4: a history that loses or does not filter the start channel fails", async () => {
  const lost = await verdict(3, { everyRunIsCli: true });
  expect(lost.actual).toContain("request_source=api returned []");
  expect(lost.actual).toContain('records request source "cli" instead of api');
  const unfiltered = await verdict(3, { historyIgnoresSource: true });
  expect(unfiltered.actual).toContain("request_source=cli returned");
  expect((await verdict(3, { cliListIgnoresSource: true })).actual).toContain("of the other channel");
  expect((await verdict(3, { detailLosesSource: true })).actual).toContain('records request source "unknown"');
  expect((await verdict(3, { historyForbidden: true })).actual).toContain("as HTTP 403");
});

test("AC-4: a refused start stops the journey with its error", async () => {
  expect((await verdict(3, { cliRunRefused: true })).actual).toBe(
    "the cli start of 00000000-0000-4000-8000-000000000001 failed (exit 1: error: no execution authority)",
  );
  await expect(exercise(3, world({ apiRunRefused: true }).ports)).rejects.toThrow("HTTP 403");
});
