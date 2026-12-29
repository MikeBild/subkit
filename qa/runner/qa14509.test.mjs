import { expect, test } from "bun:test";
import * as cases from "../http-installer-files/qa14509/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14509-http-installer-files";
const DIR = "qa/http-installer-files/qa14509";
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

// ---- 1. The Windows PowerShell installer: an in-memory Engine ----

const bytes = (value) => new TextEncoder().encode(value);
const SCRIPT = [
  "$ErrorActionPreference = \"Stop\"",
  "$SubkitVersion = $env:SUBKIT_VERSION",
  "if (-not $SubkitVersion) { $SubkitVersion = \"1.2.3\" }",
  "$SubkitInstallDir = $env:SUBKIT_INSTALL_DIR",
  "if (-not $SubkitInstallDir) { $SubkitInstallDir = Join-Path $env:LOCALAPPDATA \"Programs\\subkit\" }",
  "$asset = \"subkit-windows-x64.exe\"",
  "",
].join("\n");

function installerWorld(faults = {}) {
  let reads = 0;
  return {
    get: async (path) => {
      reads += 1;
      if (path !== "/install.ps1") return { status: 404, contentType: "application/json", bytes: bytes("{}") };
      if (faults.missing) return { status: 404, contentType: "application/json", bytes: bytes('{"code":"not_found"}') };
      let script = SCRIPT;
      if (faults.shellScript) script = "#!/bin/sh\nSUBKIT_VERSION=\"${SUBKIT_VERSION:-1.2.3}\"\nasset=subkit-linux-x64\n";
      if (faults.linuxAsset) script = script.replace("subkit-windows-x64.exe", "subkit-linux-x64");
      if (faults.armAsset) script = script.replace("subkit-windows-x64.exe", "subkit-windows-arm64.exe");
      if (faults.machineWide) script = script.replace("Join-Path $env:LOCALAPPDATA \"Programs\\subkit\"", "Join-Path $env:ProgramFiles \"subkit\"");
      if (faults.roaming) script = script.replace("$env:LOCALAPPDATA", "$env:APPDATA");
      if (faults.changesBetweenReads && reads > 1) script = script.replace("1.2.3", "1.2.4");
      return { status: 200, contentType: faults.html ? "text/html" : "text/plain; charset=UTF-8", bytes: bytes(script) };
    },
  };
}

const runInstaller = async (faults) => cases.judge(0, await cases.exercise(0, installerWorld(faults)));

test("AC-1: the selected assets and destinations are read from the script", () => {
  expect(cases.selectedAssets(SCRIPT)).toEqual(["subkit-windows-x64.exe"]);
  expect(cases.destinations(SCRIPT)).toEqual(["LOCALAPPDATA:Programs\\subkit"]);
  expect(cases.isPowerShell(SCRIPT)).toBe(true);
  expect(cases.isPowerShell("#!/bin/sh\necho $HOME\n")).toBe(false);
});

test(`AC-1: ${cases.ids[0]} passes when both reads serve the documented installer`, async () => {
  const row = await runInstaller({});
  expect(row.status, row.actual).toBe("passed");
  expect(row.expected).toBe(cases.expected[0]);
  expect(row.observation.first.pin).toBe("1.2.3");
});

const installerFaults = [
  ["missing", /first GET \/install\.ps1 answered HTTP 404/],
  ["html", /content type "text\/html" instead of text\/plain/],
  ["shellScript", /did not answer a PowerShell script/],
  ["linuxAsset", /selects the assets \["subkit-linux-x64"\] instead of \["subkit-windows-x64\.exe"\]/],
  ["armAsset", /selects the assets \["subkit-windows-arm64\.exe"\]/],
  ["machineWide", /machine-wide folder/],
  ["roaming", /no user-local Programs destination/],
  ["changesBetweenReads", /two reads of \/install\.ps1 differ/],
];
for (const [fault, message] of installerFaults)
  test(`AC-1: ${cases.ids[0]} fails on ${fault}`, async () => {
    const row = await runInstaller({ [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });

// ---- 2. Clearing a file category: an in-memory Engine for a writer and a reader ----

function filesWorld(faults = {}) {
  const files = new Map();
  const calls = [];
  const view = (file) => ({ id: file.id, status: "ready", filename: file.filename, category: file.category ?? "other" });
  return {
    calls,
    call: async (path, { as, method = "GET", body } = {}) => {
      calls.push({ as, method, path });
      if (method === "POST" && path === "/v1/files/inline") {
        if (faults.uploadFails) return { status: 413, body: { code: "too_large" } };
        const id = `fid_${files.size + 1}`;
        files.set(id, { id, filename: body.filename, category: null, bytes: Buffer.from(body.content_base64, "base64") });
        return { status: 201, body: { id, status: "ready" } };
      }
      const [route, query] = path.split("?");
      if (method === "GET" && route === "/v1/files") {
        const category = new URLSearchParams(query).get("category");
        const items = [...files.values()].filter((file) =>
          faults.staleFilter ? file.category === category || file.previous === category : file.category === category,
        );
        return { status: 200, body: { items: items.map(view), total: items.length } };
      }
      const id = route.slice("/v1/files/".length);
      const file = files.get(id);
      if (!file) return { status: 404, body: { code: "not_found" } };
      if (method === "GET") return { status: 200, body: faults.wrongId ? { ...view(file), id: "fid_other" } : view(file) };
      if (method === "PATCH") {
        if (body.category === null && faults.clearRejected) return { status: 400, body: { code: "bad_request" } };
        if (body.category === null) {
          file.previous = file.category;
          file.category = faults.keepsCategory ? file.category : faults.nullCategory ? "" : null;
        } else if (!faults.setIgnored) file.category = body.category;
        if (body.category === null && faults.losesContent) file.bytes = Buffer.from("");
        return { status: 200, body: view(file) };
      }
      return { status: 405, body: { code: "method_not_allowed" } };
    },
    download: async (path, as) => {
      calls.push({ as, method: "GET", path, download: true });
      const id = path.slice("/v1/files/".length, -"/content".length);
      const file = files.get(id);
      if (!file || faults.downloadGone) return { status: 404, bytes: bytes('{"code":"not_found"}'), code: "not_found", message: "File not found" };
      return { status: 200, bytes: new Uint8Array(file.bytes) };
    },
  };
}

const runFiles = async (faults) => {
  const world = filesWorld(faults);
  return { row: cases.judge(1, await cases.exercise(1, world)), calls: world.calls };
};

test(`AC-2: ${cases.ids[1]} passes when clearing behaves as documented`, async () => {
  const { row } = await runFiles({});
  expect(row.status, row.actual).toBe("passed");
  expect(row.expected).toBe(cases.expected[1]);
  expect(row.observation.reopened.category).toBe(cases.DEFAULT_CATEGORY);
});

test("AC-2: the writer writes every fixture, the reader reads every judged effect back", async () => {
  const { calls } = await runFiles({});
  expect(calls.filter((call) => call.method !== "GET").every((call) => call.as === "writer")).toBe(true);
  expect(calls.filter((call) => call.method === "GET").every((call) => call.as === "reader")).toBe(true);
  expect(calls.filter((call) => call.method === "PATCH").map((call) => call.path)).toHaveLength(2);
});

const fileFaults = [
  ["uploadFails", /uploading the file answered HTTP 413 too_large/],
  ["setIgnored", /before clearing, the reader's filter category=.* listed \[\] instead of the file/],
  ["clearRejected", /clearing the category answered HTTP 400 bad_request/],
  ["staleFilter", /after clearing, the reader's filter category=.* still lists the file/],
  ["keepsCategory", /still lists the file .*; after clearing, the file has the category "qa14509-intake-project" instead of the default "other"/],
  ["nullCategory", /after clearing, the file has the category "" instead of the default "other"/],
  ["wrongId", /reopened the id "fid_other"/],
  ["losesContent", /reader downloaded 0 bytes .* instead of the original/],
  ["downloadGone", /download of the file answered HTTP 404 not_found File not found/],
];
for (const [fault, message] of fileFaults)
  test(`AC-2: ${cases.ids[1]} fails on ${fault}`, async () => {
    const { row } = await runFiles({ [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });
