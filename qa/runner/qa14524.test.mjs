import { expect, test } from "bun:test";
import * as cases from "../http-intake/qa14524/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14524-http-intake";
const DIR = "qa/http-intake/qa14524";
const JSON_ID = "intake-collector-recovers-from-invalid-json-attachment";
const SECRET_ID = "intake-collector-redacts-credential-in-persisted-original";
const IDS = [JSON_ID, SECRET_ID];
const journey = (id) => catalog.journeys.find((row) => row.id === id);

for (const [index, id] of IDS.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} is registered in the launcher suite that --only selects`, () => {
    expect(cases.ids[index]).toBe(id);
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
  expect(entry.cases).toEqual(IDS);
  expect(entry.subjects).toContain("main");
  expect(entry.cleanupReceipt).toBe(true);
});

// ---- An in-memory inbox for a collector and a reader, with switchable faults ----

const PAGE = 2;
const TOKEN = /\bghp_[A-Za-z0-9]{30,}/g;
const parses = (text) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

function inbox(faults = {}) {
  const calls = [];
  // Earlier content: more than one page of each list.
  const items = Array.from({ length: 3 }, (_, n) => ({ id: `old-item-${n}` }));
  const files = Array.from({ length: 3 }, (_, n) => ({ id: `fid_old${n}`, text: "old" }));
  const requests = new Map();
  const page = (rows, path) => {
    const at = Number(new URLSearchParams(path.split("?")[1]).get("cursor") ?? 0);
    const more = at + PAGE < rows.length;
    return {
      status: 200,
      body: { items: rows.slice(at, at + PAGE).map(({ id }) => ({ id })), total: rows.length, next_cursor: more ? String(at + PAGE) : null },
    };
  };
  // Newest last, so a leftover record sits on a later page.
  const storeFile = (text) => {
    const file = { id: `fid_${files.length}`, text };
    files.push(file);
    return file;
  };
  const storeItem = (body, original, attachment = null) => {
    const item = { id: `item-${items.length}`, body, original_snapshot: { body: original, redactions: 1 }, attachment };
    items.push(item);
    return item;
  };
  const collectFile = (body) => {
    const text = Buffer.from(body.content_base64, "base64").toString("utf8");
    if (body.content_type === "application/json" && !parses(text) && !faults.malformedAccepted) {
      if (faults.leavesFile) storeFile(text);
      if (faults.leavesItem) storeItem(text, text);
      if (faults.burnsRequestId) requests.set(body.client_request_id, text);
      if (faults.wrongStatus) return { status: 400, body: { code: "content_type_mismatch" } };
      return { status: 422, body: { code: faults.wrongCode ? "unsupported_file_type" : "content_type_mismatch" } };
    }
    if (requests.has(body.client_request_id)) return { status: 409, body: { code: "conflict" } };
    requests.set(body.client_request_id, text);
    const stored = faults.reformatsJson ? JSON.stringify(JSON.parse(text), null, 2) : text;
    const file = storeFile(stored);
    if (faults.storesFileTwice) storeFile(stored);
    const attachment = faults.noAttachment ? null : { file_id: file.id, filename: body.filename };
    const item = storeItem(faults.itemTextStale ? "summary" : text, text, attachment);
    if (faults.storesItemTwice) storeItem(text, text, attachment);
    return { status: 201, body: item };
  };
  const collectText = (body) => {
    if (faults.captureRefused) return { status: 422, body: { code: "validation_failed" } };
    const clean = body.body.replace(TOKEN, faults.keepsTail ? (match) => "***" + match.slice(-20) : "***REDACTED:pat***");
    const item = storeItem(
      faults.currentLeaks ? body.body : faults.dropsText ? "***" : clean,
      faults.originalLeaks ? body.body : clean,
    );
    if (faults.noteLeaks) item.note = body.body;
    return { status: 201, body: item };
  };
  return {
    calls,
    call: async (path, { as, method = "GET", body } = {}) => {
      calls.push({ as, method, path: path.split("?")[0] });
      const route = path.split("?")[0];
      if (method === "POST" && route === "/v1/intake/items/file") return collectFile(body);
      if (method === "POST" && route === "/v1/intake/items") return collectText(body);
      if (faults.listsRefused && (route === "/v1/files" || route === "/v1/intake/items")) return { status: 403, body: { code: "forbidden" } };
      if (route === "/v1/files") return page(files, path);
      if (route === "/v1/intake/items") return page(items, path);
      const item = items.find((row) => route === `/v1/intake/items/${row.id}`);
      if (!item || faults.readerBlind) return { status: 404, body: { code: "not_found" } };
      return { status: 200, body: item };
    },
    download: async (path, as) => {
      calls.push({ as, method: "GET", path, session: true });
      const file = files.find((row) => path === `/v1/files/${row.id}/content`);
      if (!file || faults.downloadRefused) return { status: 404, text: null, code: "not_found" };
      return { status: 200, text: file.text, code: null };
    },
  };
}

const run = async (index, faults = {}) => {
  const world = inbox(faults);
  return { row: cases.judge(index, await cases.exercise(index, world)), calls: world.calls };
};

for (const [index, id] of IDS.entries()) {
  test(`AC-${index + 1}: ${id} passes when the Engine behaves as documented`, async () => {
    const { row } = await run(index);
    expect(row.status, row.actual).toBe("passed");
    expect(row.expected).toBe(cases.expected[index]);
  });

  test(`AC-${index + 1}: ${id} writes only as the collector and reads every judged effect as the reader`, async () => {
    const { calls } = await run(index);
    for (const call of calls) expect(call.as).toBe(call.method === "GET" ? "reader" : "collector");
    expect(calls.some((call) => call.method === "GET")).toBe(true);
  });
}

test(`AC-1: ${JSON_ID} corrects the bytes under the same request ID`, async () => {
  const world = inbox();
  const sent = [];
  await cases.exercise(0, { ...world, call: (path, options) => {
    if (options.method === "POST") sent.push(options.body);
    return world.call(path, options);
  } });
  expect(sent).toHaveLength(2);
  const [malformed, corrected] = sent;
  expect({ ...malformed, content_base64: null }).toEqual({ ...corrected, content_base64: null });
  const text = (body) => Buffer.from(body.content_base64, "base64").toString("utf8");
  expect(parses(text(malformed))).toBe(false);
  expect(parses(text(corrected))).toBe(true);
  expect(malformed.content_type).toBe("application/json");
});

test(`AC-2: ${SECRET_ID} never records the marker, even when SubKit leaks it`, async () => {
  const world = inbox({ currentLeaks: true, originalLeaks: true, noteLeaks: true });
  let marker;
  const seen = await cases.exercise(1, { ...world, call: (path, options) => {
    marker ??= options.body?.body.match(TOKEN)?.[0];
    return world.call(path, options);
  } });
  expect(marker).toBeString();
  const row = cases.judge(1, seen);
  expect(row.status).toBe("failed");
  expect(JSON.stringify(row)).not.toContain(marker.slice(4, 24));
  expect(JSON.stringify(row)).not.toContain(marker.slice(-20));
});

const faults = [
  [0, "malformedAccepted", /the malformed upload answered HTTP 201 instead of 422 content_type_mismatch/],
  [0, "wrongStatus", /the malformed upload answered HTTP 400 content_type_mismatch instead of 422/],
  [0, "wrongCode", /the malformed upload answered HTTP 422 unsupported_file_type instead of 422/],
  [0, "leavesFile", /the malformed upload left the file fid_3/],
  [0, "leavesItem", /the malformed upload left the item item-3/],
  [0, "burnsRequestId", /the corrected upload answered HTTP 409 conflict instead of 201/],
  [0, "storesItemTwice", /the corrected upload added 2 items/],
  [0, "storesFileTwice", /the corrected upload added 2 files/],
  [0, "itemTextStale", /the item text is "summary" instead of/],
  [0, "reformatsJson", /the reader's download returned .* instead of/],
  [0, "noAttachment", /the reopened item names no attached file/],
  [0, "downloadRefused", /the reader's download of \/v1\/files\/fid_3\/content answered HTTP 404 not_found/],
  [0, "readerBlind", /the reader's GET \/v1\/intake\/items\/item-3 answered HTTP 404 not_found/],
  [0, "listsRefused", /the reader's GET \/v1\/intake\/items answered HTTP 403 forbidden/],
  [1, "captureRefused", /^collecting the text answered HTTP 422 validation_failed instead of 201$/],
  [1, "currentLeaks", /^the item content still contains the credential marker/],
  [1, "originalLeaks", /^the captured original still contains the credential marker/],
  [1, "keepsTail", /the captured original still contains part of the credential marker.*the item content still contains part of the credential marker/],
  [1, "noteLeaks", /^another field of the reopened item still contains the credential marker$/],
  [1, "dropsText", /^the item content lost the ordinary text/],
  [1, "readerBlind", /^the reader's GET \/v1\/intake\/items\/item-3 answered HTTP 404 not_found$/],
];

for (const [index, fault, message] of faults)
  test(`AC-${index + 1}: ${IDS[index]} fails on ${fault}`, async () => {
    const { row } = await run(index, { [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });
