import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { writeFileSync } from "node:fs";
const base = process.env.QA_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + "/evidence/knowledge-curator.json";
const headers = { Authorization: "Bearer " + key, "Content-Type": "application/json" };
async function call(method, path, body) {
  const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const text = await response.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: response.status, json };
}
const result = { journey: "knowledge-curator-versioned-runbook", release: process.env.QA_RELEASE_TAG, checks: [] };
const plan = [
  ["create", "Create a synthetic runbook", {http:201, idReturned:true}],
  ["read", "Open the initial runbook", {http:200, hasVersion:true, documents:1}],
  ["update", "Edit the source using its last observed version", {http:200}],
  ["history", "Review current and previous versions", {http:200, total:2, currentFlags:[true,false]}],
  ["original", "Open version 1 and compare its content to the initial text", {http:200, matchesInitialText:true}],
  ["restore", "Restore version 1 as a new revision", {http:200, version:3}],
  ["search", "Find the restored runbook by its unique name", {http:200, sourceFound:true}],
];
const steps = plan.map(([id, action, expected]) => ({
  id, action, expected, actual:null, status:"unexecuted", evidence:[],
}));
const testCase = {
  id: result.journey, title:"Wissensquelle bearbeiten und wiederherstellen",
  preconditions:["Isolated synthetic workspace", "Curator with knowledge source access"],
  started_at:new Date().toISOString(), steps,
};
function check(id, actual) {
  const step = steps.find(item => item.id === id);
  step.actual = actual;
  step.finished_at = new Date().toISOString();
  step.status = isDeepStrictEqual(step.expected, actual) ? "passed" : "failed";
  step.evidence = ["knowledge-curator.json"];
  result.checks.push({ name:step.action, passed:step.status === "passed" });
  assert.deepEqual(actual, step.expected, step.action);
}
try {
  const unique = "QA-" + crypto.randomUUID();
  const original = "# " + unique + "\n\nRotate the synthetic cache every 15 minutes.";
  const created = await call("POST", "/v1/knowledge-sources/inline", { name: unique, content: original });
  check("create", {http:created.status, idReturned:typeof created.json?.id === "string"});
  const id = created.json.id;
  const first = await call("GET", "/v1/knowledge-sources/" + id + "/content");
  check("read", {http:first.status, hasVersion:Boolean(first.json?.version), documents:first.json?.documents?.length ?? null});
  const revised = "# " + unique + "\n\nRotate the synthetic cache every 30 minutes after review.";
  const edited = await call("PUT", "/v1/knowledge-sources/" + id + "/content", { expected_version: first.json.version, path: first.json.documents[0].path, content: revised });
  check("update", {http:edited.status});
  const history = await call("GET", "/v1/knowledge-sources/" + id + "/history");
  check("history", {http:history.status, total:history.json?.total ?? null, currentFlags:history.json?.items?.map(v => v.current) ?? null});
  const old = await call("GET", "/v1/knowledge-sources/" + id + "/history/1");
  check("original", {http:old.status, matchesInitialText:old.json?.documents?.[0]?.content === original});
  const restored = await call("POST", "/v1/knowledge-sources/" + id + "/restore/1");
  check("restore", {http:restored.status, version:restored.json?.version ?? null});
  const search = await call("GET", "/v1/knowledge-sources/search?q=" + encodeURIComponent(unique));
  check("search", {http:search.status, sourceFound:Array.isArray(search.json?.hits) && search.json.hits.some(hit => hit.knowledge_source_id === id || hit.id === id)});
  result.sourceId = id; result.status = "passed";
} catch (error) {
  result.status = steps.some(step => step.status === "failed") ? "failed" : "inconclusive";
  if (result.status === "inconclusive") {
    const interrupted = steps.find(step => step.status === "unexecuted");
    if (interrupted) interrupted.status = "inconclusive";
  }
  result.reason = error instanceof Error ? error.name : "unknown";
  throw error;
}
finally {
  testCase.status = result.status;
  testCase.finished_at = new Date().toISOString();
  writeFileSync(evidence, JSON.stringify(result, null, 2), {mode:0o600});
  writeFileSync(process.env.QA_RUNTIME + "/evidence/spec-results.json", JSON.stringify({
    schema_version:1, release:process.env.QA_RELEASE_TAG ?? result.release, cases:[testCase],
  }, null, 2), {mode:0o600});
}
