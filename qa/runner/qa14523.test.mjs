import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { exercise, expected, ids, judge } from "../http-journeys/qa14523/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14523-http";
const DIR = "qa/http-journeys/qa14523";
const journey = (id) => catalog.journeys.find((row) => row.id === id);

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(SUITE);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe(`${DIR}/cases.mjs`);
    expect(selectedCases(catalog, SUITE, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English and keeps the spec's criterion`, async () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
    const spec = await readFile("features/QA-14523-automate-4-http-journeys/spec.md", "utf8");
    expect(spec).toContain(`  - ${expected[index]}\n`);
  });
}

test(`Rules: ${SUITE} is a main launcher with a cleanup receipt and lists every case`, () => {
  const suite = catalog.suites[SUITE];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", `${DIR}/local.sh`]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

// ---- An in-memory Engine with switchable faults ----

const sha = (text) => createHash("sha256").update(text).digest("hex");
const ok = (body, status = 200) => ({ status, body: structuredClone(body) });
const no = (status, code) => ({ status, body: { code } });
const PEOPLE = { member: "member", "member-readback": "member", reader: "reader" };

function world(faults = {}) {
  const calls = [];
  const files = new Map();
  const items = new Map();
  const setups = new Map();
  let clock = 0;

  const setup = (person, method, body) => {
    const row = setups.get(person) ?? { first_job: null, services: [], updated_at: null };
    if (method === "GET") return faults.setupUnreadable && row.updated_at ? no(403, "forbidden") : ok(row);
    const limits = { first_job: faults.lowLimit ? 119 : 120, services: faults.lowLimit ? 49 : 50 };
    const [[field, value]] = Object.entries(body);
    const tooLong = value.length > limits[field];
    if (tooLong && !faults.acceptsOversize && !faults.truncatesOversize && !faults.savesRefused && !faults.clearsRefused)
      return faults.crashesOversize ? no(500, "internal") : no(400, "bad_request");
    let stored = value;
    if (tooLong && faults.truncatesOversize) stored = value.slice(0, limits[field]);
    if (tooLong && faults.clearsRefused) stored = field === "services" ? [] : null;
    if (!tooLong && faults.altersValid) stored = value.slice(1);
    if (!(faults.dropsSave && !tooLong)) setups.set(person, { ...row, [field]: stored, updated_at: ++clock });
    return tooLong && (faults.savesRefused || faults.clearsRefused) ? no(400, "bad_request") : ok(setups.get(person) ?? row);
  };

  const file = (id, action, method, body) => {
    const row = files.get(id);
    if (!row) return no(404, "not_found");
    if (action === "finalize") {
      if (row.data === null) return no(404, "not_found");
      if (row.status === "ready") {
        if (faults.repeatBumpsVersion) row.version += 1;
        if (faults.repeatChangesDigest) row.sha256 = sha("other");
        if (faults.repeatReopens) row.status = "pending";
        if (faults.repeatLosesBytes) row.data = undefined;
        if (faults.repeatMixesBytes) row.data = "other";
        if (faults.repeatAccepted) return ok(row);
        return faults.repeatWrongCode ? no(404, "not_found") : no(409, "conflict");
      }
      if (faults.firstFinalizeFails) return no(422, "sha256_mismatch");
      Object.assign(row, { status: "ready", sha256: body.sha256 });
    }
    return ok({ id, status: row.status, version: row.version, sha256: row.sha256 });
  };

  const item = (id, method, body) => {
    const row = items.get(id);
    if (!row || faults.itemHidden) return no(404, "not_found");
    if (method === "GET") return ok(row);
    if (body.expected_version !== row.version) return no(409, "version_conflict");
    if (body.body === "") {
      if (faults.emptyClearsBody) row.body = "";
      if (faults.emptyRestoresOriginal) row.body = row.original_snapshot.body;
      if (faults.emptyBumpsVersion) row.version += 1;
      if (faults.emptyAccepted) return ok(row);
      return faults.emptyWrongCode ? no(422, "invalid") : no(400, "bad_request");
    }
    if (faults.editRefused) return no(403, "forbidden");
    if (!faults.editDropped) row.body = body.body;
    if (faults.editRewritesOriginal) row.original_snapshot.body = body.body;
    row.version += 1;
    return ok(row);
  };

  const answer = (path, { method = "GET", body, as }) => {
    const [, , kind, id, action] = path.split("/");
    if (path === "/v1/identity/me/setup") return setup(PEOPLE[as], method, body);
    if (path === "/v1/files/batch-create") {
      if (faults.allocationRefused) return no(403, "forbidden");
      const fid = `fid_${files.size + 1}`;
      files.set(fid, { status: "pending", version: 1, sha256: null, data: null });
      return ok({ files: [{ id: fid, upload_url: `/v1/files/${fid}/upload`, headers: { "content-length": String(body.files[0].size_bytes) }, dedup: false }] }, 201);
    }
    if (kind === "files") return file(id, action, method, body);
    if (path === "/v1/intake/items") {
      if (faults.captureRefused) return no(403, "forbidden");
      const row = { id: "item-1", title: body.title, body: body.body, note: "", state: "collected", category: null, version: 1,
        original_snapshot: { title: body.title, body: body.body } };
      items.set(row.id, row);
      return ok(row, 201);
    }
    return item(path.split("/")[4], method, body);
  };

  const record = (path, { as, method = "GET" }) => {
    expect(Object.keys(PEOPLE)).toContain(as);
    calls.push({ as, method, path });
  };
  return {
    calls,
    call: async (path, options) => {
      record(path, options);
      return answer(path, options);
    },
    raw: async (path, options) => {
      record(path, options);
      files.get(path.split("/")[3]).data = options.bytes;
      return faults.uploadRefused ? { status: 400, code: "bad_request" } : { status: 200, code: null };
    },
    download: async (path) => {
      record(path, { as: "reader" });
      const { data } = files.get(path.split("/")[3]);
      return data === undefined ? { status: 404, code: "not_found", text: null } : { status: 200, code: null, text: data };
    },
  };
}

const run = async (index, faults = {}) => {
  const engine = world(faults);
  return { row: judge(index, await exercise(index, engine)), engine };
};

for (const [index, id] of ids.entries())
  test(`AC-${index + 1}: ${id} passes when the Engine behaves as documented`, async () => {
    const { row, engine } = await run(index);
    expect(row.status, row.actual).toBe("passed");
    expect(row.expected).toBe(expected[index]);
    // The member writes with one key; every readback uses an independent one.
    for (const call of engine.calls) expect(call.as === "member", `${call.method} ${call.path}`).toBe(call.method !== "GET");
  });

test("AC-2/AC-3: the writes sit exactly on and one above the published maximum and share no value", async () => {
  for (const [index, field, maximum] of [[1, "services", 50], [2, "first_job", 120]]) {
    const { row } = await run(index);
    const { valid, oversized } = row.observation;
    expect([...valid].length, field).toBe(maximum);
    expect([...oversized].length, field).toBe(maximum + 1);
    expect([...valid].filter((entry) => [...oversized].includes(entry))).toEqual([]);
  }
});

const faults = [
  [0, "allocationRefused", /^allocating the upload slot answered HTTP 403 forbidden$/],
  [0, "uploadRefused", /^uploading the bytes answered HTTP 400 bad_request$/],
  [0, "firstFinalizeFails", /^the first finalize answered HTTP 422 sha256_mismatch$/],
  [0, "repeatAccepted", /^the second finalize answered HTTP 200 instead of 409 conflict$/],
  [0, "repeatWrongCode", /^the second finalize answered HTTP 404 not_found instead of 409 conflict$/],
  [0, "repeatBumpsVersion", /^after the second finalize the reader saw version 2 instead of 1$/],
  [0, "repeatChangesDigest", /^after the second finalize the reader saw sha256 "[0-9a-f]+" instead of "[0-9a-f]+"$/],
  [0, "repeatReopens", /^after the second finalize the reader saw status "pending" instead of "ready"$/],
  [0, "repeatLosesBytes", /^after the second finalize the reader's download answered HTTP 404 not_found$/],
  [0, "repeatMixesBytes", /^after the second finalize the reader downloaded "other" instead of /],
  ...[1, 2].flatMap((index) => [
    [index, "lowLimit", /^saving (50 slugs|120 characters) answered HTTP 400 bad_request$/],
    [index, "dropsSave", /^after saving (50 slugs|120 characters) the second key read /],
    [index, "altersValid", /^after saving (50 slugs|120 characters) the second key read /],
    [index, "setupUnreadable", /the second key's read answered HTTP 403 forbidden/],
    [index, "acceptsOversize", /^the replacement with (51 slugs|121 characters) answered HTTP 200 instead of 400 bad_request; after the replacement /],
    [index, "truncatesOversize", /^the replacement with (51 slugs|121 characters) answered HTTP 200 instead of 400 bad_request; after the replacement /],
    [index, "crashesOversize", /^the replacement with (51 slugs|121 characters) answered HTTP 500 internal instead of 400 bad_request$/],
    [index, "savesRefused", /^after the replacement with (51 slugs|121 characters) the second key read /],
    [index, "clearsRefused", /^after the replacement with (51 slugs|121 characters) the second key read (\[\]|null) instead of /],
  ]),
  [3, "captureRefused", /^collecting the note answered HTTP 403 forbidden$/],
  [3, "itemHidden", /^the reader's read of the collected note answered HTTP 404 not_found$/],
  [3, "editRefused", /^the valid body edit answered HTTP 403 forbidden$/],
  [3, "editDropped", /^after the valid edit the reader saw body "Original.*" instead of "Revised/],
  [3, "editRewritesOriginal", /^after the valid edit the reader saw original_snapshot /],
  [3, "emptyAccepted", /^the empty replacement answered HTTP 200 instead of 400 bad_request$/],
  [3, "emptyWrongCode", /^the empty replacement answered HTTP 422 invalid instead of 400 bad_request$/],
  [3, "emptyClearsBody", /^after the empty replacement the reader saw body "" instead of "Revised/],
  [3, "emptyRestoresOriginal", /^after the empty replacement the reader saw body "Original.*" instead of "Revised/],
  [3, "emptyBumpsVersion", /^after the empty replacement the reader saw version 3 instead of 2$/],
];
for (const [index, fault, message] of faults)
  test(`AC-${index + 1}: ${ids[index]} fails on ${fault}`, async () => {
    const { row } = await run(index, { [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });
