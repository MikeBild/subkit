import { expect, test } from "bun:test";
import * as cases from "../http-files/qa14514/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14514-http-files";
const DIR = "qa/http-files/qa14514";
const journey = (id) => catalog.journeys.find((row) => row.id === id);

for (const [index, id] of cases.ids.entries()) {
  test(`AC-${index + 1}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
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

const sha = (buffer) => cases.sha256(new Uint8Array(buffer));

function filesWorld(faults = {}) {
  const files = new Map();
  const calls = [];
  let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString();
  const view = (file) => ({
    id: faults.wrongId ? "fid_other" : file.id, status: "ready", filename: file.filename,
    description: file.description, description_source: file.source, category: "other",
    version: file.versions.at(-1).version, sha256: sha(file.versions.at(-1).bytes), updated_at: file.updated_at,
  });
  const matches = (file, needle) =>
    [file.filename, "text/plain", "other", ...(faults.staleSearch ? [file.previous] : []), file.description]
      .some((value) => value != null && value.toLowerCase().includes(needle.toLowerCase()));
  return {
    calls,
    call: async (path, { as, method = "GET", body } = {}) => {
      calls.push({ as, method, path });
      if (method === "POST" && path === "/v1/files/inline") {
        if (faults.uploadFails) return { status: 413, body: { code: "too_large" } };
        const id = `fid_${files.size + 1}`;
        files.set(id, {
          id, filename: body.filename, description: null, source: "llm", updated_at: stamp(),
          versions: [{ version: 1, bytes: Buffer.from(body.content_base64, "base64") }],
        });
        return { status: 201, body: { id, status: "ready" } };
      }
      const [route, query] = path.split("?");
      if (method === "GET" && route === "/v1/files") {
        const params = new URLSearchParams(query);
        const items = [...files.values()].filter((file) =>
          (!params.get("q") || matches(file, params.get("q"))) &&
          (!params.get("description_source") || file.source === params.get("description_source")) &&
          !(faults.searchMisses && params.get("q") && !params.get("description_source") && file.description));
        return { status: 200, body: { items: items.map(view), total: items.length } };
      }
      const [, , , id, tail] = route.split("/");
      const file = files.get(id);
      if (!file) return { status: 404, body: { code: "not_found" } };
      if (method === "GET" && tail === "versions") {
        if (faults.historyRefused) return { status: 403, body: { code: "forbidden" } };
        const keep = faults.keepsAll ? file.versions : faults.keepsNineteen ? file.versions.slice(-20) : file.versions.slice(-21);
        let items = keep.map((row, index) => ({ version: row.version, current: index === keep.length - 1, sha256: sha(row.bytes) })).reverse();
        if (faults.oldestFirst) items = items.reverse();
        if (faults.twoCurrent) items[1] = { ...items[1], current: true };
        if (faults.wrongHash) items[3] = { ...items[3], sha256: "0".repeat(64) };
        return { status: 200, body: { items } };
      }
      if (method === "POST" && tail === "replace") {
        if (faults.replaceRefusedAt && file.versions.length + 1 === faults.replaceRefusedAt)
          return { status: 409, body: { code: "duplicate_content" } };
        const version = file.versions.length + 1;
        if (!faults.replaceIgnored || version < 12) file.versions.push({ version, bytes: Buffer.from(body.content_base64, "base64") });
        return { status: 200, body: { ...view(file), version: faults.replaceIgnored && version >= 12 ? version - 1 : version } };
      }
      if (method === "GET") return { status: 200, body: view(file) };
      if (method === "PATCH") {
        const keys = Object.keys(body);
        if (!keys.length) {
          if (faults.emptyTouches) file.updated_at = stamp();
          if (faults.emptyAccepted) return { status: 200, body: view(file) };
          if (faults.emptyWrongCode) return { status: 422, body: { code: "validation_failed" } };
          return { status: 400, body: { code: "bad_request", message: "request validation failed" } };
        }
        if ("description" in body) {
          if (body.description === null && faults.clearRejected) return { status: 400, body: { code: "bad_request" } };
          if (body.description !== null && faults.editIgnored) return { status: 200, body: view(file) };
          file.previous = file.description;
          file.description = body.description === null && faults.keepsDescription ? file.description : body.description;
          if (body.description !== null || !faults.keepsHumanSource) file.source = body.description === null ? "llm" : "human";
          if (body.description === null && faults.renames) file.filename = "renamed.txt";
          if (body.description === null && faults.deletes) files.delete(id);
        }
        file.updated_at = stamp();
        return { status: 200, body: view(file) };
      }
      return { status: 405, body: { code: "method_not_allowed" } };
    },
    download: async (path, as) => {
      calls.push({ as, method: "GET", path, download: true });
      const id = path.split("/")[3];
      const file = files.get(id);
      if (!file || faults.downloadGone) return { status: 404, bytes: new TextEncoder().encode('{"code":"not_found"}'), code: "not_found", message: "File not found" };
      const row = faults.servesFirst ? file.versions[0] : file.versions.at(-1);
      return { status: 200, bytes: new Uint8Array(row.bytes) };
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

  test(`Edge: ${id} fails with the upload's answer when the fixture cannot be created`, async () => {
    const { row } = await run(index, { uploadFails: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(/uploading the file answered HTTP 413 too_large/);
  });
}

const faultsByCase = [
  [
    ["searchMisses", /with the description set, the reader's search q=qa14514term\w+ listed \[\] instead of the file/],
    ["clearRejected", /clearing the description answered HTTP 400 bad_request/],
    ["keepsDescription", /after clearing, the reader's search q=\w+ still lists the file .*; after clearing, the file still has the description "Synthetic intake note/],
    ["staleSearch", /after clearing, the reader's search q=\w+ still lists the file/],
    ["renames", /after clearing, the file is named "renamed.txt"/],
    ["wrongId", /listed \["fid_other"\] instead of the file fid_1/],
    ["deletes", /after clearing, the reader's GET \/v1\/files\/fid_1 answered HTTP 404 not_found/],
  ],
  [
    ["keepsAll", /listed the versions \[22,21,.*,2,1\] instead of \[22,21,.*,2\].*; version 1 is still in the history after 21 replacements/],
    ["keepsNineteen", /listed the versions \[22,.*,3\] instead of \[22,.*,2\]/],
    ["oldestFirst", /listed the versions \[2,3,.*,22\] instead of \[22,.*,2\] \(newest first\)$/],
    ["twoCurrent", /the history marks \[22,21\] as current instead of \[22\]/],
    ["wrongHash", /the history's version 19 has sha256 0{64} instead of the uploaded/],
    ["replaceRefusedAt", /replacement 4 \(version 5\) answered HTTP 409 duplicate_content/, 5],
    ["replaceIgnored", /replacement 11 answered version 11 instead of 12/],
    ["historyRefused", /the reader's GET \/v1\/files\/fid_1\/versions answered HTTP 403 forbidden/],
    ["servesFirst", /the reader downloaded \d+ bytes \(sha256 \w+\) instead of version 22/],
    ["downloadGone", /the reader's download of the file answered HTTP 404 not_found File not found/],
  ],
  [
    ["emptyAccepted", /the empty PATCH answered HTTP 200 null instead of 400 "bad_request"/],
    ["emptyWrongCode", /the empty PATCH answered HTTP 422 "validation_failed" instead of 400 "bad_request"/],
    ["emptyTouches", /the empty PATCH changed the file from .*updated_at.* to /],
    ["editIgnored", /after the edit, the reader saw the description null instead of "Synthetic recovered description qa14514edit\w+"/],
    ["wrongId", /after the edit, the reader reopened the id "fid_other" instead of fid_1/],
  ],
  [
    ["keepsHumanSource", /after clearing, the reader's filter description_source=human&q=qa14514human\w+ still lists the file fid_1/],
    ["keepsDescription", /after clearing, the file still has the description "Synthetic manual description"/],
    ["clearRejected", /clearing the description answered HTTP 400 bad_request/],
    ["deletes", /unfiltered search q=\w+ listed \[\] instead of the retained file fid_1/],
    ["renames", /after clearing, the file is named "renamed.txt"/],
    ["wrongId", /filter description_source=human&q=\w+ listed \["fid_other"\] instead of the file fid_1/],
  ],
];

for (const [index, faults] of faultsByCase.entries())
  for (const [fault, message, value = true] of faults)
    test(`AC-${index + 1}: ${cases.ids[index]} fails on ${fault}`, async () => {
      const { row } = await run(index, { [fault]: value });
      expect(row.status).toBe("failed");
      expect(row.actual).toMatch(message);
    });

test("AC-1: the search term is only in the description, never in the file name", async () => {
  const { row } = await run(0);
  expect(row.observation.filename).not.toContain(row.observation.term);
  expect(row.observation.description).toContain(row.observation.term);
  expect(row.observation.unset.ids).toEqual([]);
});

test("AC-2: every replacement uploads distinct bytes, so no duplicate-content refusal can mask the history", async () => {
  const replaced = [];
  const world = filesWorld();
  const call = world.call;
  world.call = (path, options) => {
    if (path.endsWith("/replace")) replaced.push(options.body.content_base64);
    return call(path, options);
  };
  const row = cases.judge(1, await cases.exercise(1, world));
  expect(row.status, row.actual).toBe("passed");
  expect(replaced).toHaveLength(cases.REPLACEMENTS);
  expect(new Set(replaced).size).toBe(cases.REPLACEMENTS);
});
