import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { exercise, expected, ids, judge } from "../cli/qa14477/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14477-cli";
const digest = (content) => createHash("sha256").update(content).digest("hex");

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-4: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
    expect(journey(id).source.path).toBe("qa/cli/qa14477/cases.mjs");
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1..AC-3: the launcher suite runs local.sh and lists exactly the three journeys", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14477/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.cleanupReceipt).toBe(true);
});

test("AC-1: the forced retransmission expects the existing file, not a second record (#1774)", () => {
  expect(journey(ids[0]).criteria).toEqual([
    "Uploading a previously delivered file again with --no-dedup transfers its bytes anew, answers with the existing file and says that the content already existed; the inventory still holds exactly one active file with that content, unchanged and downloadable with the same SHA-256.",
  ]);
  expect(journey(ids[0]).reason).toBeUndefined();
});

test("AC-3: the approved English criterion replaces the German one", () => {
  expect(journey(ids[2]).criteria).toEqual([
    "After the reimport and the restore, the source ID stays the same. The third version is current and its content hash equals that of the first version.",
  ]);
});

// ---- In-memory Engine behind the CLI and HTTP ports ----

const PLAINTEXT = "sk_synthetic_one_time_value";

function engine(faults = {}) {
  const files = new Map();
  const disk = new Map();
  const sources = new Map();
  const keys = [];
  const workflows = new Map();
  const calls = [];
  const secrets = [];
  let sequence = 0;
  const next = (prefix) => `${prefix}_${++sequence}`;
  const json = (value) => JSON.stringify(value);
  const run = (stdout, callsMade = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls: callsMade });

  function upload(path, flags) {
    const bytes = disk.get(path);
    const sha256 = digest(bytes);
    const asJson = flags.includes("--json");
    const dedup = !flags.includes("--no-dedup") || faults.noDedupIgnored;
    const existing = [...files.values()].find((row) => row.sha256 === sha256);
    const batch = { method: "POST", path: "/v1/files/batch-create", status: 201 };
    const answer = (row, marker, made) => {
      const { bytes: _, ...view } = row;
      const text = marker ? `already existed  ${row.id}  delivery.bin\n` : `uploaded  ${row.id}  delivery.bin\n`;
      return run(asJson ? json({ ...view, ...(marker === undefined ? {} : { dedup: marker }) }) : text, made);
    };
    if (dedup && existing) return answer(existing, undefined, [batch]);
    const id = next("fid");
    const sent = [
      batch,
      ...(faults.noBytesSent ? [] : [{ method: "PUT", path: `/v1/files/${id}/upload`, status: 200 }]),
      { method: "POST", path: `/v1/files/${id}/finalize`, status: 200 },
    ];
    const row = { id, status: "ready", filename: "delivery.bin", version: 1, size_bytes: bytes.length, sha256, bytes };
    if (existing && !faults.secondRecord) {
      if (faults.slotLeftBehind) files.set(id, { ...row, status: "pending", sha256: null });
      if (faults.earlierChanged) existing.version += 1;
      if (faults.slotReported) return answer({ ...existing, id }, true, sent);
      return answer(existing, faults.unmarked || (faults.unmarkedText && !asJson) ? undefined : true, sent);
    }
    files.set(id, row);
    return answer(row, false, sent);
  }

  function importBundle(folder, slug) {
    const content = disk.get(`${folder}/topic.md`);
    const found = [...sources.values()].find((row) => row.slug === slug);
    if (!found || faults.reimportCreatesSource) {
      const id = next("ks");
      sources.set(id, { id, slug, versions: [content] });
      return run(json({ outcome: "created", knowledge_source: { id, slug } }));
    }
    found.versions.push(content);
    return run(json({ outcome: "updated", knowledge_source: { id: found.id, slug } }));
  }

  function cli(args) {
    calls.push({ channel: "cli", args });
    const [group, verb, ...rest] = args;
    if (group === "files" && verb === "upload") return upload(rest[0], rest.slice(1));
    if (group === "apikeys" && verb === "create") {
      const name = rest[rest.indexOf("--name") + 1];
      const scopes = faults.keyScopes ?? rest[rest.indexOf("--scopes") + 1].split(",");
      const key = { id: next("key"), name, scopes };
      keys.push(key);
      return run(json({ ...key, plaintext_key: PLAINTEXT }));
    }
    if (group === "apikeys" && verb === "list")
      return run(json(keys.map((key) => (faults.listShowsValue ? { ...key, plaintext_key: PLAINTEXT } : key))));
    if (group === "knowledge-sources" && verb === "import") return importBundle(rest[0], rest[rest.indexOf("--slug") + 1]);
    if (group === "knowledge-sources" && verb === "restore") {
      const source = sources.get(rest[0]);
      const to = Number(rest[rest.indexOf("--to") + 1]);
      source.versions.push(faults.restoreLatest ? source.versions.at(-1) : source.versions[to - 1]);
      return run(json({ version: source.versions.length, knowledge_source: { id: source.id } }));
    }
    return run("", [], 1, "unknown command");
  }

  function http(path, { as, key, method = "GET", body }) {
    calls.push({ channel: "http", path, as: as ?? "case", method });
    const route = path.split("?")[0];
    const readOnly = key === PLAINTEXT;
    if (readOnly && method !== "GET" && !faults.keyCanWrite) return { status: 403, body: { code: "forbidden" } };
    if (route === "/v1/files") return { status: 200, body: { items: [...files.values()].map(({ bytes, ...row }) => row) } };
    let match = route.match(/^\/v1\/files\/([^/]+)(\/content)?$/);
    if (match) {
      const row = files.get(match[1]);
      if (!row) return { status: 404, body: { code: "not_found" } };
      if (match[2]) {
        const bytes = faults.corruptDownload ? Buffer.from("corrupt") : row.bytes;
        return { status: 200, bytes };
      }
      const { bytes, ...view } = row;
      return { status: 200, body: view };
    }
    if (route === "/v1/identity/api-keys")
      return { status: 200, body: { items: keys.map((row) => (faults.inventoryShowsValue ? { ...row, plaintext_key: PLAINTEXT } : row)) } };
    if (route === "/v1/workflows" && method === "POST") {
      const workflow = { id: next("wf"), name: body.name };
      workflows.set(workflow.id, workflow);
      return { status: 201, body: workflow };
    }
    if (route === "/v1/workflows") {
      if (faults.keyCannotRead && readOnly) return { status: 403, body: { code: "forbidden" } };
      return { status: 200, body: { items: [...workflows.values()] } };
    }
    match = route.match(/^\/v1\/workflows\/([^/]+)(\/metadata)?$/);
    if (match) {
      const workflow = workflows.get(match[1]);
      if (faults.keyCannotRead && readOnly) return { status: 403, body: { code: "forbidden" } };
      if (match[2]) workflow.name = body.name;
      return { status: 200, body: { ...workflow } };
    }
    if (route === "/v1/knowledge-sources")
      return { status: 200, body: { items: [...sources.values()].map(({ id, slug }) => ({ id, slug })) } };
    match = route.match(/^\/v1\/knowledge-sources\/([^/]+)\/history(?:\/(\d+))?$/);
    if (match) {
      const source = sources.get(match[1]);
      const view = (content, at) => ({
        version: at + 1, current: at === source.versions.length - 1, content_hash: digest(`hash:${content}`),
        documents: [{ path: "/topic.md", content }],
      });
      if (match[2]) {
        const at = Number(match[2]) - 1;
        return at < source.versions.length ? { status: 200, body: view(source.versions[at], at) } : { status: 404, body: { code: "not_found" } };
      }
      const items = source.versions.map(view).reverse().map(({ documents, ...row }) => row);
      return { status: 200, body: { items, total: items.length } };
    }
    return { status: 404, body: { code: "not_found" } };
  }

  const ports = {
    cli: async (args) => cli(args),
    request: async (path, options = {}) => {
      const reply = http(path, options);
      if (reply.status >= 300) throw new Error(`${options.method ?? "GET"} ${path} HTTP ${reply.status}`);
      return reply.body;
    },
    probe: async (path, options = {}) => {
      const reply = http(path, options);
      return { status: reply.status, code: reply.body?.code ?? null, body: reply.body };
    },
    download: async (path, options = {}) => {
      const reply = http(path, options);
      return { status: reply.status, size: reply.bytes?.length ?? 0, sha256: reply.bytes ? digest(reply.bytes) : null };
    },
    file: (name, content) => {
      const path = `/cases/${name}`;
      disk.set(path, content);
      return path;
    },
    digest,
    secret: (value) => secrets.push(value),
  };
  return { calls, ports, secrets };
}

const verdict = async (index, faults) => judge(index, await exercise(index, engine(faults).ports));

// ---- AC-1: force a fresh transfer ----

test("AC-1: a forced upload that sends the bytes again and names the existing file passes", async () => {
  const { calls, ports } = engine();
  const row = judge(0, await exercise(0, ports));
  expect(row.status, row.actual).toBe("passed");
  const uploads = calls.filter((call) => call.channel === "cli").map((call) => call.args.slice(3));
  expect(uploads).toEqual([["--json"], ["--json"], ["--json", "--no-dedup"], ["--no-dedup"]]);
  const { first, repeated, forced, slots, reread, local } = row.observation;
  expect(repeated.file.id).toBe(first.file.id);
  expect(forced.file).toMatchObject({ id: first.file.id, dedup: true });
  expect(slots).toHaveLength(2);
  for (const slot of slots) expect(reread[slot]).toEqual({ status: 404, code: "not_found" });
  expect(local.size).toBeGreaterThan(5 * 1024 * 1024);
  // Every readback runs as the separately invited reader.
  expect(calls.filter((call) => call.channel === "http").every((call) => call.as === "reader")).toBe(true);
});

for (const [fault, finding] of [
  ["noDedupIgnored", "sent its bytes 0 times"],
  ["noBytesSent", "sent its bytes 0 times"],
  ["unmarked", "the JSON answer does not say that the content already existed"],
  ["unmarkedText", "the text answer does not name"],
  ["secondRecord", "instead of the existing file"],
  ["secondRecord", "instead of only"],
  ["slotReported", "instead of the existing file"],
  ["slotLeftBehind", "the temporary upload"],
  ["earlierChanged", "the existing file changed"],
  ["corruptDownload", "the answered file downloads as"],
])
  test(`AC-1: ${fault} fails with "${finding}"`, async () => {
    const row = await verdict(0, { [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toContain(finding);
  });

test("AC-1: a failing CLI upload fails with its exit code", () => {
  const row = judge(0, {
    local: { size: 1, sha256: "a" }, first: { exit: 1, stderr: "refused", calls: [], file: null },
    repeated: { exit: 1, calls: [], file: null }, forced: { exit: 1, calls: [], file: null },
    forcedText: { exit: 1, calls: [], stdout: "" }, before: null, slots: [], reread: {}, forcedBytes: null, inventory: [],
  });
  expect(row).toMatchObject({ status: "failed" });
  expect(row.actual).toContain("exit 1");
});

// ---- AC-2: least-privilege key, shown once ----

test("AC-2: a workflow:read key that reads, is refused the write and is never shown again passes", async () => {
  const { calls, ports, secrets } = engine();
  const row = judge(1, await exercise(1, ports));
  expect(row.status, row.actual).toBe("passed");
  expect(secrets).toEqual([PLAINTEXT]);
  expect(JSON.stringify(row)).not.toContain(PLAINTEXT);
  const inventory = calls.find((call) => call.path === "/v1/identity/api-keys");
  expect(inventory.as).toBe("reader");
});

test("AC-2: a key that can rename the workflow fails", async () => {
  const row = await verdict(1, { keyCanWrite: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("not 403");
  expect(row.actual).toContain("workflow name changed");
});

test("AC-2: a key that cannot read workflows fails", async () => {
  expect((await verdict(1, { keyCannotRead: true })).status).toBe("failed");
});

test("AC-2: broader saved grants fail", async () => {
  const row = await verdict(1, { keyScopes: ["workflow:read", "workflow:write"] });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("grants");
});

test("AC-2: the key value in the HTTP inventory or in apikeys list fails", async () => {
  expect((await verdict(1, { inventoryShowsValue: true })).actual).toContain("HTTP key inventory shows the key value");
  expect((await verdict(1, { listShowsValue: true })).actual).toContain("apikeys list shows the key value");
});

// ---- AC-3: knowledge restore ----

test("AC-3: reimport and restore on one source with version 3 equal to version 1 passes", async () => {
  const { calls, ports } = engine();
  const row = judge(2, await exercise(2, ports));
  expect(row.status, row.actual).toBe("passed");
  const cli = calls.filter((call) => call.channel === "cli").map((call) => call.args.slice(0, 2).join(" "));
  expect(cli).toEqual(["knowledge-sources import", "knowledge-sources import", "knowledge-sources restore"]);
  expect(calls.filter((call) => call.channel === "http").every((call) => call.as === "reader")).toBe(true);
});

test("AC-3: a reimport that creates a second source fails", async () => {
  const row = await verdict(2, { reimportCreatesSource: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("instead of");
});

test("AC-3: a restore whose third version keeps the changed content fails", async () => {
  const row = await verdict(2, { restoreLatest: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("version 3 has content hash");
  expect(row.actual).toContain("version 3 does not hold the original topic.md");
});

test("AC-3: a history that marks another version current fails", () => {
  const hash = (n) => ({ content_hash: `h${n}`, documents: [{ path: "/topic.md", sha256: n === 2 ? "b" : "a" }] });
  const seen = {
    first: { exit: 0, id: "ks_1", outcome: "created" }, second: { exit: 0, id: "ks_1", outcome: "updated" },
    restore: { exit: 0, id: "ks_1", version: 3 }, sources: ["ks_1"],
    history: { total: 3, items: [3, 2, 1].map((version) => ({ version, current: version === 2 })) },
    versions: { 1: hash(1), 2: hash(2), 3: { ...hash(1) } }, local: { v1: "a", v2: "b" },
  };
  const row = judge(2, seen);
  expect(row.status).toBe("failed");
  expect(row.actual).toContain("as current instead of only version 3");
});
