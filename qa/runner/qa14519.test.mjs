import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import * as cases from "../http-files/qa14519/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14519-http-files";
const DIR = "qa/http-files/qa14519";
const ID = "http-file-finalize-before-upload-recovers";
const journey = (id) => catalog.journeys.find((row) => row.id === id);

test(`AC-1/AC-2: ${ID} is automated in the launcher suite that --only selects`, () => {
  expect(cases.ids).toEqual([ID]);
  expect(journey(ID)?.status).toBe("automated");
  expect(journey(ID).suite).toBe(SUITE);
  expect(journey(ID).criteria).toEqual([cases.expected[0]]);
  expect(journey(ID).source.path).toBe(`${DIR}/cases.mjs`);
  expect(selectedCases(catalog, SUITE, { kind: "main" }, [ID])).toEqual([ID]);
});

test(`Rules: ${ID} journey text is English`, () => {
  expect(germanTextLines(JSON.stringify(journey(ID), null, 1))).toEqual([]);
});

test(`Rules: ${SUITE} is a main launcher with a cleanup receipt and lists every case`, () => {
  const entry = catalog.suites[SUITE];
  expect(entry.kind).toBe("launcher");
  expect(entry.command).toEqual(["bash", `${DIR}/local.sh`]);
  expect(entry.cases).toEqual(cases.ids);
  expect(entry.subjects).toContain("main");
  expect(entry.cleanupReceipt).toBe(true);
});

// ---- An in-memory Engine upload lifecycle for a writer and a reader, with switchable faults ----

const sha = (text) => createHash("sha256").update(text).digest("hex");

function uploadWorld(faults = {}) {
  const files = new Map();
  const calls = [];
  const view = (file) => ({
    id: faults.wrongId ? "fid_other" : file.id, status: file.status, filename: file.filename,
    size_bytes: file.size, sha256: file.status === "ready" ? (faults.hashStale ? sha("") : file.sha256) : null,
  });
  const record = (as, method, path) => calls.push({ as, method, path });
  const find = (path) => files.get(path.split("/")[3]);
  return {
    calls,
    call: async (path, { as, method = "GET", body } = {}) => {
      record(as, method, path);
      if (method === "POST" && path === "/v1/files/batch-create") {
        if (faults.allocRefused) return { status: 400, body: { code: "bad_request" } };
        const grants = body.files.map((entry) => {
          const id = `fid_${files.size + 1}`;
          files.set(id, { id, filename: entry.filename, size: entry.size_bytes, status: "pending", object: null, sha256: null });
          return faults.dedupGrant
            ? { id, upload_url: "", headers: {}, expires_in: 0, dedup: true }
            : { id, upload_url: `/v1/files/${id}/upload`, headers: { "content-length": String(entry.size_bytes) }, expires_in: 900, dedup: false };
        });
        return { status: 201, body: { files: grants } };
      }
      const file = find(path);
      if (!file || file.status === "deleted") return { status: 404, body: { code: "not_found", message: "file not found" } };
      if (method === "GET") {
        if (as !== "writer" && faults.readerBlind) return { status: 404, body: { code: "not_found" } };
        return { status: 200, body: view(file) };
      }
      if (method === "POST" && path.endsWith("/finalize")) {
        if (file.status !== "pending") return { status: 409, body: { code: "conflict", message: `cannot finalize: status=${file.status}` } };
        if (file.object === null) {
          if (faults.prematureAccepted) {
            file.status = "ready";
            file.sha256 = body.sha256;
            return { status: 200, body: view(file) };
          }
          if (faults.prematureCrashes) return { status: 500, body: { code: "internal" } };
          if (faults.slotConsumed) file.status = "failed";
          if (faults.slotDeleted) file.status = "deleted";
          return { status: 404, body: { code: faults.prematureWrongCode ? "object_missing" : "not_found", message: "uploaded object not found" } };
        }
        if (faults.finalizeRefused) return { status: 409, body: { code: "conflict" } };
        if (sha(file.object) !== body.sha256) return { status: 422, body: { code: "sha256_mismatch" } };
        if (!faults.finalizeLeavesPending) {
          file.status = "ready";
          file.sha256 = body.sha256;
        }
        return { status: 200, body: view(file) };
      }
      return { status: 405, body: { code: "method_not_allowed" } };
    },
    raw: async (path, { as, method = "GET", bytes, headers = {} } = {}) => {
      record(as, method, path);
      const file = find(path);
      if (!file || file.status === "deleted") return { status: 404, text: null, code: "not_found" };
      if (method === "PUT" && path.endsWith("/upload")) {
        if (file.status !== "pending" || faults.uploadRefused) return { status: 409, text: null, code: "conflict" };
        if (headers["content-length"] !== String(Buffer.byteLength(bytes))) return { status: 400, text: null, code: "bad_request" };
        file.object = bytes;
        return { status: 200, text: "", code: null };
      }
      // An API-key download is an external request the Egress rule holds for a person's approval.
      if (method === "GET" && path.endsWith("/content")) return { status: 409, text: null, code: "approval_required" };
      return { status: 405, text: null, code: "method_not_allowed" };
    },
    download: async (path, as) => {
      calls.push({ as, method: "GET", path, session: true });
      const file = find(path);
      if (!file || file.status === "deleted" || !path.endsWith("/content")) return { status: 404, text: null, code: "not_found" };
      if (file.status !== "ready") return { status: 409, text: null, code: "conflict" };
      return { status: 200, text: faults.contentStale ? "" : file.object, code: null };
    },
  };
}

const run = async (faults = {}) => {
  const world = uploadWorld(faults);
  return { row: cases.judge(0, await cases.exercise(0, world)), calls: world.calls };
};

test(`AC-1: ${ID} passes when the Engine behaves as documented`, async () => {
  const { row } = await run();
  expect(row.status, row.actual).toBe("passed");
  expect(row.expected).toBe(cases.expected[0]);
  expect(row.observation.premature).toEqual({ http: 404, code: "not_found" });
  expect(row.observation.afterPremature.status).toBe("pending");
  expect(row.observation.content.text).toBe(row.observation.data);
});

test(`AC-1: ${ID} writes only as the writer and reads every judged effect as the reader`, async () => {
  const { calls } = await run();
  expect(calls.filter((call) => call.method !== "GET").every((call) => call.as === "writer")).toBe(true);
  expect(calls.filter((call) => call.method === "GET").every((call) => call.as === "reader")).toBe(true);
  expect(calls.map((call) => `${call.method} ${call.path.replace(/fid_\d+/, "{id}")}`)).toEqual([
    "POST /v1/files/batch-create",
    "GET /v1/files/{id}",
    "POST /v1/files/{id}/finalize",
    "GET /v1/files/{id}",
    "PUT /v1/files/{id}/upload",
    "POST /v1/files/{id}/finalize",
    "GET /v1/files/{id}",
    "GET /v1/files/{id}/content",
  ]);
  expect(calls.at(-1).session).toBe(true);
});

const faults = [
  ["allocRefused", /^allocating the upload slot answered HTTP 400 bad_request$/],
  ["dedupGrant", /the upload slot came back as a dedup hit without an upload URL/],
  ["prematureAccepted", /finalizing the empty slot answered HTTP 200 instead of 404 not_found/],
  ["prematureCrashes", /finalizing the empty slot answered HTTP 500 internal instead of 404 not_found/],
  ["prematureWrongCode", /finalizing the empty slot answered HTTP 404 object_missing instead of 404 not_found/],
  ["slotConsumed", /after the premature finalize, the reader saw the file as "failed" instead of "pending".*uploading the bytes answered HTTP 409 conflict/],
  ["slotDeleted", /after the premature finalize, the reader's GET \/v1\/files\/fid_1 answered HTTP 404 not_found.*uploading the bytes answered HTTP 404 not_found/],
  ["uploadRefused", /uploading the bytes answered HTTP 409 conflict/],
  ["finalizeRefused", /finalizing after the upload answered HTTP 409 conflict/],
  ["finalizeLeavesPending", /finalizing after the upload answered status "pending" instead of "ready".*the reader saw the file as "pending" instead of "ready".*the reader's download of \/v1\/files\/fid_1\/content answered HTTP 409 conflict/],
  ["hashStale", /the reader saw SHA-256 [0-9a-f]{64} instead of [0-9a-f]{64}/],
  ["contentStale", /the reader's download returned "" instead of "Synthetic QA14519 upload/],
  ["readerBlind", /the reader's GET \/v1\/files\/fid_1 before the premature finalize answered HTTP 404 not_found/],
  ["wrongId", /the reader opened "fid_other" instead of fid_1/],
];

for (const [fault, message] of faults)
  test(`AC-1: ${ID} fails on ${fault}`, async () => {
    const { row } = await run({ [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });

test("AC-1: every run uploads unique bytes, so no earlier upload can satisfy the slot by deduplication", async () => {
  const [first, second] = [await run(), await run()];
  expect(first.row.observation.data).not.toBe(second.row.observation.data);
  expect(first.row.observation.filename).not.toBe(second.row.observation.filename);
});
