import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

const { QA_BASE: base, SUBKIT_API_KEY: curator, QA_RELEASE_TAG: release, QA_RUNTIME: runtime } = process.env;
assert.equal(new URL(base).hostname, "127.0.0.1");
assert.ok(curator);
const evidence = runtime + "/evidence";
const cases = [];
const observations = [];
const sources = "/v1/knowledge-sources";

async function request(key, method, path, body) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(key ? { authorization: "Bearer " + key } : {}),
      ...(body ? { "content-type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  return { status: response.status, body: await response.json() };
}

async function readReader() {
  const member = await request(curator, "POST", "/v1/identity/users", {
    email: "knowledge-reader@example.test", display_name: "Knowledge Reader", role: "member", invite: {},
  });
  assert.equal(member.status, 201);
  const redeemed = await request(null, "POST", "/v1/identity/invites/redeem", {
    token: member.body.invite.plaintext_token,
  });
  assert.equal(redeemed.status, 200);
  assert.equal(redeemed.body.user_id, member.body.id);
  assert.ok(typeof redeemed.body.api_key === "string" && redeemed.body.api_key !== curator);
  return redeemed.body.api_key;
}

async function search(reader, query, tags) {
  const params = new URLSearchParams({ q: query, ...(tags ? { tags } : {}) });
  return request(reader, "GET", sources + "/search?" + params);
}

function sourceIds(reply) {
  assert.equal(reply.status, 200);
  return [...new Set(reply.body.hits.map(hit => hit.knowledge_source_id))].sort();
}

async function waitForSources(reader, query, ids, tags) {
  for (let attempt = 1; attempt <= 30; attempt++) {
    const reply = await search(reader, query, tags);
    const actual = sourceIds(reply);
    if (ids.every(id => actual.includes(id)) || attempt === 30) {
      return { query, ...(tags ? { tags } : {}), attempts: attempt, reply };
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}

async function create(name, query, tag, raw) {
  const reply = await request(curator, "POST", sources + "/inline", {
    name: name + " " + query, content: "# " + name + "\n\n" + query + " synthetic runbook passage.", tags: [tag],
  });
  raw.push({ action: "create", status: reply.status, id: reply.body.id, tag });
  assert.equal(reply.status, 201);
  assert.ok(reply.body.id);
  return reply.body.id;
}

function recordStep(steps, id, expected, actual) {
  steps.push({ id, action: id, expected, actual, status: "passed", evidence: "knowledge-withdrawal.json" });
}

async function goal(id, title, check) {
  const item = { id, title, steps: [] };
  cases.push(item);
  const query = "withdraw" + randomUUID().replaceAll("-", "").slice(0, 12);
  const raw = [];
  observations.push({ id, query, responses: raw });
  try {
    await check(item.steps, raw, query);
    item.status = "passed";
  } catch (error) {
    item.status = "failed";
    item.error = String(error.message).split("\n")[0];
    process.exitCode = 1;
  }
}

try {
  const reader = await readReader();
  await goal("knowledge-curator-withdraw-source-removes-reader-search", "Withdraw a retired runbook from search", async (steps, raw, query) => {
    const id = await create("Retired runbook", query, "withdraw", raw);
    const ready = await waitForSources(reader, query, [id]);
    const content = await request(reader, "GET", sources + "/" + id + "/content");
    raw.push({ action: "search before withdrawal", ...ready }, { action: "read content before withdrawal", reply: content });
    assert.deepEqual(sourceIds(ready.reply), [id]);
    assert.equal(content.status, 200);
    assert.ok(content.body.documents.some(document => document.content.includes(query)));
    recordStep(steps, "reader-finds-published-source", "Reader finds and opens the indexed runbook", { id, contentStatus: content.status });

    const removed = await request(curator, "DELETE", sources + "/" + id);
    raw.push({ action: "hard delete", reply: removed });
    assert.deepEqual(removed, { status: 200, body: { deleted: true } });
    const after = await search(reader, query);
    const detail = await request(reader, "GET", sources + "/" + id);
    const inaccessible = await request(reader, "GET", sources + "/" + id + "/content");
    raw.push({ action: "search after withdrawal", query, reply: after },
      { action: "read detail after withdrawal", reply: detail },
      { action: "read content after withdrawal", reply: inaccessible });
    assert.deepEqual(sourceIds(after), []);
    assert.equal(detail.status, 404);
    assert.equal(inaccessible.status, 404);
    recordStep(steps, "reader-confirms-withdrawal", "Search is empty and direct detail and content are unavailable",
      { withdrawn: id, search_hits: after.body.hits.length, detail: detail.status, content: inaccessible.status });
  });

  await goal("knowledge-curator-withdraw-only-selected-source", "Withdraw one of two similarly tagged sources", async (steps, raw, query) => {
    const left = await create("Retire", query, "paired", raw);
    const right = await create("Keep", query, "paired", raw);
    const before = await waitForSources(reader, query, [left, right], "paired");
    raw.push({ action: "search both paired sources", ...before });
    assert.deepEqual(sourceIds(before.reply), [left, right].sort());
    const removed = await request(curator, "DELETE", sources + "/" + left);
    raw.push({ action: "hard delete selected source", reply: removed });
    assert.deepEqual(removed, { status: 200, body: { deleted: true } });
    const after = await search(reader, query, "paired");
    const retained = await request(reader, "GET", sources + "/" + right + "/content");
    raw.push({ action: "search paired sources after withdrawal", query, tags: "paired", reply: after },
      { action: "read retained sibling content", reply: retained });
    assert.deepEqual(sourceIds(after), [right]);
    assert.equal(retained.status, 200);
    assert.ok(retained.body.documents.some(document => document.content.includes(query)));
    recordStep(steps, "reader-keeps-sibling", "Only the selected source disappears and the sibling still opens",
      { withdrawn: left, retained: right, hits: sourceIds(after), content: retained.status });
  });

  await goal("knowledge-reader-narrows-search-by-source-tags", "Find the relevant knowledge domain by tag", async (steps, raw, query) => {
    const north = await create("North", query, "north-domain", raw);
    const south = await create("South", query, "south-domain", raw);
    const control = await waitForSources(reader, query, [north, south]);
    raw.push({ action: "unfiltered indexed control", ...control });
    const unfiltered = sourceIds(control.reply);
    assert.ok(unfiltered.includes(north) && unfiltered.includes(south));
    const filtered = await search(reader, query, "north-domain");
    raw.push({ action: "filtered reader search", query, tags: "north-domain", reply: filtered });
    assert.deepEqual(sourceIds(filtered), [north]);
    assert.ok(filtered.body.hits.every(hit => hit.source_tags.includes("north-domain")));
    recordStep(steps, "reader-filters-domain", "Both sources are searchable and the tag returns only North",
      { north, south, unfiltered, filtered: sourceIds(filtered) });
  });
} finally {
  writeFileSync(evidence + "/knowledge-withdrawal.json", JSON.stringify({ release, cases, observations }, null, 2) + "\n");
  writeFileSync(evidence + "/spec-results.json", JSON.stringify({ schema_version: 1, release, cases }, null, 2) + "\n");
}
