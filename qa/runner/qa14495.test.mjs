import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { DOCUMENT, FILENAME, exercise, expected, ids, judge } from "../cli/qa14495/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14495-cli";
const digest = (content) => createHash("sha256").update(content).digest("hex");
const [shareId] = ids;

test(`AC-1/AC-3: ${shareId} is automated in the launcher suite that --only selects`, () => {
  expect(journey(shareId)?.status).toBe("automated");
  expect(journey(shareId).suite).toBe(suiteName);
  expect(journey(shareId).criteria).toEqual([expected[0]]);
  expect(journey(shareId).expected).toBe(expected[0]);
  expect(journey(shareId).source.path).toBe("qa/cli/qa14495/cases.mjs");
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14495/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
  expect(selectedCases(catalog, suiteName, { kind: "main" }, [shareId])).toEqual([shareId]);
});

test(`Rules: ${shareId} journey text is English`, () => {
  expect(germanTextLines(JSON.stringify(journey(shareId), null, 1))).toEqual([]);
});

test("Out of scope: the comma-separated header journey stays as it is", () => {
  const vault = journey("cli-vault-attach-documented-comma-separated-headers");
  expect(vault.status).not.toBe("automated");
  expect(vault.suite).toBeUndefined();
});

// ---- In-memory Engine behind the ports ----

function world(faults = {}) {
  const files = new Map();
  const links = [];
  const disk = new Map();
  const connectors = [];
  let sequence = 0;
  const next = (prefix) => `${prefix}_${String(++sequence).padStart(4, "0")}`;
  const run = (stdout, calls = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls });
  const store = (bytes, filename) => {
    const id = next("fid");
    files.set(id, { id, filename, bytes, sha256: digest(bytes), size_bytes: bytes.length, status: "ready" });
    return id;
  };
  const link = (id, ref) => {
    const [resource_type, resource_id] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
    links.push({ file_id: id, resource_type, resource_id });
  };

  const cli = async (args) => {
    const [group, verb, ...rest] = args;
    const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : null);
    if (group === "files" && verb === "upload") {
      if (faults.uploadFails) return run("", [], 1, "bad_input");
      const bytes = disk.get(rest[0]);
      const id = store(bytes, FILENAME);
      if (!faults.uploadLinkIgnored) link(id, option("--link-to"));
      if (faults.secondLinkedEarly) link(id, faults.secondLinkedEarly);
      return run(JSON.stringify({ id, filename: FILENAME, sha256: digest(bytes) }), [
        { method: "POST", path: "/v1/files/inline", status: 201 },
        { method: "POST", path: `/v1/files/${id}/links`, status: 201 },
      ]);
    }
    if (group === "files" && verb === "link") {
      if (faults.linkFails) return run("", [], 1, "not_found");
      const id = rest[0];
      const target = option("--to");
      const calls = [];
      let owned = id;
      if (faults.linkCopies) {
        const original = files.get(id);
        owned = store(faults.linkCopyChanged ? Buffer.from("changed") : original.bytes, original.filename);
        calls.push({ method: "POST", path: "/v1/files/inline", status: 201 });
      }
      if (faults.linkMoves) links.splice(links.findIndex((row) => row.file_id === id), 1);
      if (!faults.linkIgnored) link(owned, target);
      if (faults.storedBytesChanged) {
        const row = files.get(id);
        row.bytes = Buffer.concat([row.bytes, Buffer.from("\n")]);
        if (!faults.metadataStale) Object.assign(row, { sha256: digest(row.bytes), size_bytes: row.bytes.length });
      }
      calls.push({ method: "POST", path: `/v1/files/${owned}/links`, status: 201 });
      return run(JSON.stringify({ file_id: owned, resource: target }), calls);
    }
    throw new Error("unexpected CLI " + args.join(" "));
  };

  const read = (row) => ({ id: row.id, filename: row.filename, sha256: row.sha256, size_bytes: row.size_bytes, status: row.status });
  const request = async (path, { as, method = "GET", body } = {}) => {
    if (path === "/v1/connectors" && method === "POST") {
      expect(as).toBe("owner");
      const id = next("connector");
      connectors.push({ id, ...body });
      return { id };
    }
    expect(as).toBe("reader");
    const url = new URL(path, "http://engine.test");
    if (url.pathname === "/v1/files") {
      const owner = url.searchParams.get("linked_to");
      const matches = owner
        ? [...new Set(links.filter((row) => `${row.resource_type}:${row.resource_id}` === owner).map((row) => row.file_id))]
        : [...files.keys()];
      return { items: matches.map((id) => read(files.get(id))) };
    }
    const id = decodeURIComponent(url.pathname.split("/")[3]);
    return read(files.get(id));
  };
  const content = async (path, { as }) => {
    expect(as).toBe("reader");
    if (faults.downloadRefused) return { status: 409, bytes: Buffer.from('{"code":"approval_required"}') };
    const id = decodeURIComponent(path.split("/")[3]);
    return { status: 200, bytes: files.get(id).bytes };
  };
  const ports = {
    cli,
    request,
    content,
    receiver: { url: "http://127.0.0.1:1" },
    file: (name, value) => {
      const path = "/case/" + name;
      disk.set(path, Buffer.from(value));
      return path;
    },
    digest,
  };
  return { ports, files, links, connectors };
}

const verdict = async (faults) => judge(0, await exercise(0, world(faults).ports));

test("AC-1: one stored object listed by both owners with unchanged bytes passes", async () => {
  const state = world();
  const row = judge(0, await exercise(0, state.ports));
  expect(row.status, row.actual).toBe("passed");
  expect(state.connectors.map((item) => item.driver)).toEqual(["http", "http"]);
  expect(state.files.size).toBe(1);
  expect(row.observation.content).toEqual({ status: 200, size: DOCUMENT.length, sha256: digest(DOCUMENT) });
  expect(row.observation.after.first).toEqual(row.observation.after.second);
});

test("AC-1: a link that stores a second copy fails on the duplicated object", async () => {
  const row = await verdict({ linkCopies: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/instead of exactly the one stored object/);
  expect(row.actual).toMatch(/write requests besides the link/);
});

test("AC-1: a copy with changed bytes for the second owner fails", async () => {
  const row = await verdict({ linkCopies: true, linkCopyChanged: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/second owner lists/);
});

test("AC-1: a link that moves the file away from the first owner fails", async () => {
  const row = await verdict({ linkMoves: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/first owner lists \[\]/);
});

test("AC-1: a link the Engine ignores fails on the second owner's inventory", async () => {
  const row = await verdict({ linkIgnored: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/second owner lists \[\] instead of only fid_/);
});

test("AC-1: bytes changed by the link fail on the metadata and on the download", async () => {
  const row = await verdict({ storedBytesChanged: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/stored metadata reads 16 bytes/);
  expect(row.actual).toMatch(/downloaded content has 16 bytes/);
});

test("AC-1: changed content behind unchanged metadata still fails on the download", async () => {
  const row = await verdict({ storedBytesChanged: true, metadataStale: true });
  expect(row.status).toBe("failed");
  expect(row.actual).not.toMatch(/stored metadata/);
  expect(row.actual).toMatch(/downloaded content has 16 bytes/);
});

test("AC-1: a refused content download fails with its HTTP status", async () => {
  const row = await verdict({ downloadRefused: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/HTTP 409/);
});

test("AC-1: a second owner that holds the file before the CLI link fails", async () => {
  // connector_0002 is the second connector the case creates (sequence: connector, connector, fid).
  const row = await verdict({ secondLinkedEarly: "connector:connector_0002" });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/before the link the first owner listed \["fid_0003"\] and the second \["fid_0003"\]/);
});

test("AC-1: an upload that drops --link-to fails before the link", async () => {
  const row = await verdict({ uploadLinkIgnored: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/before the link the first owner listed \[\]/);
});

test("AC-1: failing CLI upload or link fails with its exit code", async () => {
  expect((await verdict({ uploadFails: true })).actual).toMatch(/files upload --link-to connector:\S+ failed \(exit 1: bad_input\)/);
  expect((await verdict({ linkFails: true })).actual).toMatch(/files link fid_\S+ --to connector:\S+ failed \(exit 1: not_found\)/);
});
