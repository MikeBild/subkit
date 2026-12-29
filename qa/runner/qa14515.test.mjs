import { expect, test } from "bun:test";
import * as cases from "../http-files/qa14515/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14515-http-files";
const DIR = "qa/http-files/qa14515";
const journey = (id) => catalog.journeys.find((row) => row.id === id);

for (const [index, id] of cases.ids.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(SUITE);
    expect(journey(id).criteria).toEqual([cases.expected[index]]);
    expect(journey(id).source.path).toBe(`${DIR}/cases.mjs`);
    expect(selectedCases(catalog, SUITE, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test(`Rules: ${SUITE} is a main launcher with a cleanup receipt and lists every case`, () => {
  const entry = catalog.suites[SUITE];
  expect(entry.kind).toBe("launcher");
  expect(entry.command).toEqual(["bash", `${DIR}/local.sh`]);
  expect(entry.cases).toEqual(cases.ids);
  expect(entry.subjects).toContain("main");
  expect(entry.cleanupReceipt).toBe(true);
});

// ---- An in-memory Engine for a writer and a reader, with switchable faults ----

const bucket = (size) => (size < 1024 ? "lt_1kb" : "1kb_1mb");

function filesWorld(faults = {}) {
  const files = new Map();
  const calls = [];
  const live = () => [...files.values()].filter((file) => !file.deleted || faults.listsDeleted);
  const view = (file) => ({
    id: faults.wrongId ? "fid_other" : file.id, status: "ready", filename: file.filename,
    content_type: "text/plain", description: null, category: file.category, size_bytes: file.size,
  });
  const matches = (file, needle) =>
    [file.filename, "text/plain", file.category, ...(faults.searchesContent ? [file.text] : [])]
      .some((value) => value != null && value.toLowerCase().includes(needle.toLowerCase()));
  const counted = () => [...files.values()].filter((file) => !file.deleted || faults.statsCountDeleted);
  const stats = () => {
    const rows = counted();
    const by_size_bucket = {};
    for (const file of rows) by_size_bucket[bucket(file.size)] = (by_size_bucket[bucket(file.size)] ?? 0) + 1;
    return {
      total: rows.length + (faults.statsOffByOne ? 1 : 0),
      by_status: { ready: (faults.statusStale ? [...files.values()] : rows).length },
      by_size_bucket: faults.bucketStale ? Object.fromEntries(Object.entries(by_size_bucket).map(([k, v]) => [k, v + 1])) : by_size_bucket,
      dedup_hits: 0, scan_verdicts: { clean: rows.length },
    };
  };
  return {
    calls,
    call: async (path, { as, method = "GET", body } = {}) => {
      calls.push({ as, method, path });
      if (method === "POST" && path === "/v1/files/inline") {
        if (faults.uploadFails) return { status: 413, body: { code: "too_large" } };
        const id = `fid_${files.size + 1}`;
        const text = Buffer.from(body.content_base64, "base64").toString("utf8");
        files.set(id, { id, filename: body.filename, category: "other", text, size: Buffer.byteLength(text), deleted: false });
        return { status: 201, body: { id, status: "ready" } };
      }
      const [route, query] = path.split("?");
      if (method === "GET" && route === "/v1/files/stats") {
        if (faults.statsRefused) return { status: 403, body: { code: "forbidden" } };
        return { status: 200, body: stats() };
      }
      if (method === "GET" && route === "/v1/files") {
        const params = new URLSearchParams(query);
        if (faults.searchRefused && params.get("q")) return { status: 400, body: { code: "bad_request" } };
        const items = live().filter((file) => !params.get("q") || matches(file, params.get("q")))
          .filter((file) => !(faults.categoryUnsearchable && params.get("q") === file.category));
        const all = faults.siblingDropped ? items.filter((file) => file.id !== "fid_2") : items;
        return { status: 200, body: { items: all.map(view), total: all.length + (faults.listTotalStale ? 1 : 0) } };
      }
      const [, , , id] = route.split("/");
      const file = files.get(id);
      if (!file || file.deleted || (faults.siblingGone && id === "fid_2")) return { status: 404, body: { code: "not_found" } };
      if (method === "GET") return { status: 200, body: view(file) };
      if (method === "PATCH") {
        if (faults.categoryRejected) return { status: 400, body: { code: "bad_request" } };
        if (!faults.categoryIgnored) file.category = body.category;
        if (faults.categoryEverywhere) for (const other of files.values()) other.category = body.category;
        return { status: 200, body: view(file) };
      }
      if (method === "DELETE") {
        if (faults.deleteRefused) return { status: 403, body: { code: "forbidden" } };
        if (!faults.deleteIgnored) file.deleted = true;
        if (faults.deletesSibling) files.get("fid_2").deleted = true;
        return { status: 204, body: null };
      }
      return { status: 405, body: { code: "method_not_allowed" } };
    },
  };
}

const run = async (index, faults = {}) => {
  const world = filesWorld(faults);
  return { row: cases.judge(index, await cases.exercise(index, world)), calls: world.calls };
};

for (const [index, id] of cases.ids.entries()) {
  test(`AC-${index + 1}: ${id} passes when the Engine behaves as documented`, async () => {
    const { row } = await run(index);
    expect(row.status, row.actual).toBe("passed");
    expect(row.expected).toBe(cases.expected[index]);
  });

  test(`AC-${index + 1}: ${id} writes only as the writer and reads every judged effect as the reader`, async () => {
    const { calls } = await run(index);
    expect(calls.filter((call) => call.method !== "GET").every((call) => call.as === "writer")).toBe(true);
    expect(calls.filter((call) => call.method === "GET").every((call) => call.as === "reader")).toBe(true);
  });

  test(`Edge: ${id} fails with the upload's answer when a fixture cannot be created`, async () => {
    const { row } = await run(index, { uploadFails: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(/uploading the file answered HTTP 413 too_large/);
  });
}

const faultsByCase = [
  [
    ["categoryUnsearchable", /with the category set, the reader's search q=qa-cobalt-\w+ listed \[\] instead of the file fid_1/],
    ["categoryIgnored", /the reader saw the category "other" instead of "qa-cobalt-\w+"/],
    ["categoryRejected", /assigning the category answered HTTP 400 bad_request/],
    ["categoryEverywhere", /listed \["fid_1","fid_2"\] instead of the file fid_1.*; the sibling fid_2 now has the category "qa-cobalt-\w+"/],
    ["searchRefused", /the reader's search q=qa-cobalt-\w+ before the category answered HTTP 400 bad_request/],
    ["wrongId", /listed \["fid_other"\] instead of the file fid_1/],
  ],
  [
    ["deleteRefused", /deleting the file answered HTTP 403 forbidden/],
    ["deleteIgnored", /after the delete, the reader's list still includes the deleted file fid_1.*the statistics total stayed 2 instead of 1/],
    ["listsDeleted", /after the delete, the reader's list still includes the deleted file fid_1/],
    ["statsCountDeleted", /after the delete, the statistics total stayed 2 instead of 1/],
    ["statsOffByOne", /the statistics total is 3 while the reader's list holds 2 files/],
    ["statusStale", /after the delete, the statistics count 2 "ready" files instead of 1/],
    ["bucketStale", /after the delete, the statistics size buckets add up to 2 instead of 1/],
    ["deletesSibling", /the sibling fid_2 is missing from the reader's list after the delete/],
    ["siblingDropped", /the sibling fid_2 is missing from the reader's list after the delete/],
    ["siblingGone", /after the delete, the reader's GET \/v1\/files\/fid_2 of the sibling answered HTTP 404 not_found/],
    ["listTotalStale", /after the delete, the reader's list reports total 2 for 1 listed files/],
    ["statsRefused", /the reader's GET \/v1\/files\/stats before the delete answered HTTP 403 forbidden/],
  ],
];

for (const [index, faults] of faultsByCase.entries())
  for (const [fault, message] of faults)
    test(`AC-${index + 1}: ${cases.ids[index]} fails on ${fault}`, async () => {
      const { row } = await run(index, { [fault]: true });
      expect(row.status).toBe("failed");
      expect(row.actual).toMatch(message);
    });

test("AC-1: the category term is in neither filename nor the file contents", async () => {
  const contents = [];
  const world = filesWorld();
  const call = world.call;
  world.call = (path, options) => {
    if (path === "/v1/files/inline") contents.push(Buffer.from(options.body.content_base64, "base64").toString("utf8"));
    return call(path, options);
  };
  const row = cases.judge(0, await cases.exercise(0, world));
  expect(row.status, row.actual).toBe("passed");
  const { category, filenames } = row.observation;
  expect(category).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  expect(category.length).toBeLessThanOrEqual(40);
  expect(filenames).toHaveLength(2);
  for (const value of [...filenames, ...contents]) expect(value.toLowerCase()).not.toContain(category);
});

test("AC-1: a search that also matches file contents still selects only the classified file", async () => {
  const { row } = await run(0, { searchesContent: true });
  expect(row.status, row.actual).toBe("passed");
});
