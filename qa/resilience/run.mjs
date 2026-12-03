import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { createSpecResults } from "../spec-results.mjs";

const base = new URL(process.env.QA_BASE);
if (base.hostname !== "127.0.0.1") throw new Error("Expected isolated loopback runtime");
const project = process.env.QA_PROJECT;
if (!project || !/^[a-z0-9][a-z0-9_-]*$/i.test(project)) throw new Error("Missing isolated Compose project");
const runtime = process.env.QA_RUNTIME;
const auth = { authorization: "Bearer " + process.env.SUBKIT_API_KEY, "content-type": "application/json" };
const report = createSpecResults({ file: runtime + "/evidence/spec-results.json", release: process.env.QA_RELEASE_TAG });
const log = ["engine.jsonl"];

function compose(...args) {
  execFileSync("docker", ["compose", "-p", project, "-f", runtime + "/docker-compose.yml", ...args],
    { timeout: 120000, stdio: "inherit" });
}
async function request(path, options = {}) {
  return fetch(new URL(path, base), { headers: auth, signal: AbortSignal.timeout(4500), ...options });
}
async function probe(path) {
  try { return (await request(path)).status; }
  catch { return null; }
}
async function within(check, milliseconds) {
  const start = Date.now();
  let value;
  do {
    value = await check();
    if (value.met) return { ...value, milliseconds: Date.now() - start };
    await sleep(500);
  } while (Date.now() - start < milliseconds);
  return { ...value, milliseconds: Date.now() - start };
}

const slug = "qa-resilience-" + crypto.randomUUID().slice(0,8);
let saved;
try {
  await report.runCase({ id: "operator-draft-engine-restart", title: "Operator recovers a saved draft after an engine restart", steps: [
    { id: "save", action: "Save a synthetic transformation draft", expected: "201, workflow and version IDs" },
    { id: "recover", action: "Restart only this project's engine and reopen the draft", expected: "The identical draft version and digest are readable" },
    { id: "single", action: "Look up the saved workflow", expected: "One matching workflow ID and slug" }
  ] }, async ({ pass, fail }) => {
    const created = await request("/v1/workflows/drafts", { method: "POST", body: JSON.stringify({ definition: {
      name: slug, slug, steps: [{ id: "result", kind: "transform", language: "javascript", expression: "return 1;" }]
    } }) });
    const value = await created.json();
    if (created.status !== 201 || !value.workflow_id || !value.version_id || !value.digest)
      return fail("save", { http: created.status, hasId: Boolean(value.workflow_id), hasVersion: Boolean(value.version_id), hasDigest: Boolean(value.digest) }, log);
    saved = value;
    pass("save", { http: created.status, workflowId: saved.workflow_id, versionId: saved.version_id }, log);
    compose("stop", "engine");
    compose("up", "-d", "--wait", "--wait-timeout", "90", "engine");
    const response = await request("/v1/workflows/" + saved.workflow_id + "/draft");
    const recovered = await response.json();
    const same = response.status === 200 && recovered.workflow_id === saved.workflow_id &&
      recovered.version_id === saved.version_id && recovered.digest === saved.digest;
    if (!same) return fail("recover", { http: response.status, same }, log);
    pass("recover", { http: response.status, same }, log);
    const listResponse = await request("/v1/workflows");
    const body = await listResponse.json();
    const rows = body.items ?? body;
    const matches = Array.isArray(rows) ? rows.filter(row => row.id === saved.workflow_id && row.slug === slug).length : null;
    (listResponse.ok && matches === 1 ? pass : fail)("single", { matching_records: matches }, log);
  });

  await report.runCase({ id: "operator-readiness-database-outage", title: "Operator sees loss and recovery of database readiness", steps: [
    { id: "before", action: "Check readiness before interruption", expected: "HTTP 200" },
    { id: "outage", action: "Stop the disposable database and poll readiness", expected: "Readiness stops reporting HTTP 200 within 25 seconds" },
    { id: "resume", action: "Restart the same database volume and poll the unchanged engine", expected: "HTTP 200 returns within 90 seconds" }
  ] }, async ({ pass, fail, block }) => {
    const initial = await probe("/ready");
    if (initial !== 200) return block("before", "No healthy baseline; observed " + String(initial), log);
    pass("before", { http: initial }, log);
    try {
      compose("stop", "postgres");
      const outage = await within(async () => { const http = await probe("/ready"); return { met: http !== 200, http }; }, 25000);
      (outage.met ? pass : fail)("outage", outage, log);
    } finally {
      compose("up", "-d", "--wait", "--wait-timeout", "90", "postgres");
    }
    const recovery = await within(async () => { const http = await probe("/ready"); return { met: http === 200, http }; }, 90000);
    (recovery.met ? pass : fail)("resume", recovery, log);
  });
} finally {
  report.write({ layer: "release-package-resilience" });
}
if (report.cases.some(item => item.status !== "passed")) process.exitCode = 1;
