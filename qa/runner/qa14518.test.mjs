import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ADJUSTED, JOBS, exercise, expected, ids, judge } from "../http-journeys/qa14518/cases.mjs";
import { collect, dispatch } from "../http-journeys/qa14518/client.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const SUITE = "launcher-qa14518-http";
const DIR = "qa/http-journeys/qa14518";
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
    const spec = await readFile("features/QA-14518-automate-4-http-journeys/spec.md", "utf8");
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

// Exact decimals at three places, enough for every fixture amount.
const units = (text) => {
  const [, sign, whole, fraction = ""] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  return BigInt(sign + whole + fraction.padEnd(3, "0"));
};
const decimal = (value, scale) => {
  const digits = String(value < 0n ? -value : value).padStart(4, "0");
  const fraction = digits.slice(-3);
  const kept = scale === undefined ? fraction.replace(/0+$/, "") : fraction.slice(0, scale);
  return (value < 0n ? "-" : "") + digits.slice(0, -3) + (kept ? "." + kept : "");
};
const sandbox = (faults) => ({
  money: {
    add: (a, b) => (faults.floatMoney ? String(Number(a) + Number(b)) : decimal(units(a) + units(b))),
    sub: (a, b) => decimal(units(a) - units(b)),
    compare: (a, b) => (faults.comparesEqual || units(a) === units(b) ? 0 : units(a) < units(b) ? -1 : 1),
    round: (value, _scale, mode) => {
      const amount = units(value);
      const size = amount < 0n ? -amount : amount;
      const [cents, rest] = [size / 10n, size % 10n];
      const up = rest > 5n || (rest === 5n && (mode !== "halfEven" || faults.halfUp || cents % 2n === 1n));
      const rounded = (cents + (up ? 1n : 0n)) * 10n;
      return decimal(amount < 0n ? -rounded : rounded, 2);
    },
  },
});

const sha = (text) => createHash("sha256").update(text).digest("hex");
const ok = (body, status = 200) => ({ status, body });
const no = (status, code) => ({ status, body: { code } });

function world(faults = {}) {
  const calls = [];
  const claimed = [];
  const runs = new Map();
  const files = new Map();
  let definition;
  let pid = 100;
  let store;
  const execute = (def, body) => {
    const id = `run-${runs.size + 1}`;
    const [step] = def.steps;
    let output = new Function("input", "sk", step.expression)({ input: body.input }, sandbox(faults));
    if (faults.swapsResults && body.async) output = { ...output, total: 20 - output.total };
    const run = { id, key: body.idempotency_key, step: step.id, output, polls: 0, async: body.async === true,
      status: faults.runFails ? "failed" : "succeeded", input: body.input,
      workflow_id: body.workflow_id ?? null, authority_id: body.execution_authority_id ?? null };
    runs.set(id, run);
    return run;
  };
  const stored = (run) => {
    if (!faults.storedCentLost) return run.output;
    return { ...run.output, balance: String(Number(run.output.balance)) };
  };
  const start = (body) => {
    if (faults.startRefused) return no(409, "execution_authority_unavailable");
    if (body.source === "draft") {
      const run = execute(body.definition, body);
      return ok({ execution_id: run.id, status: run.status, output: run.output });
    }
    const known = [...runs.values()].find((run) => run.key === body.idempotency_key);
    if (known && !faults.replayStartsRun) return ok({ execution_id: known.id, status: known.status, ...(faults.replayUnmarked ? {} : { idempotent_replay: true }) });
    if (faults.sameId && runs.size) return ok({ execution_id: "run-1", status: "queued" }, 202);
    const run = execute(definition, body);
    if (known && faults.replayHidesRun) return ok({ execution_id: known.id, status: known.status, idempotent_replay: true });
    return body.async && !faults.asyncBlocks ? ok({ execution_id: run.id, status: "queued" }, 202) : ok({ execution_id: run.id, status: run.status });
  };
  const slots = (entries) => {
    if (faults.batchRefused && entries.length > 1) return no(400, "bad_request");
    const grants = entries.map((entry) => {
      const known = [...files.values()].find((file) => file.status === "ready" && file.sha256 === entry.sha256);
      if (known && !faults.ignoresDedup) return { id: known.id, upload_url: "", headers: {}, expires_in: 0, dedup: true };
      const id = `fid_${files.size + 1}`;
      files.set(id, { id, filename: entry.filename, status: "pending", sha256: entry.sha256, size: entry.size_bytes, data: null });
      return { id, upload_url: `/v1/files/${id}/upload`, headers: { "content-length": String(entry.size_bytes) }, expires_in: 900, dedup: false };
    });
    if (entries.length > 1) {
      if (faults.groupsKnownFirst) grants.sort((a, b) => Number(b.dedup) - Number(a.dedup));
      if (faults.swapsNew) [grants[0], grants[2]] = [grants[2], grants[0]];
      if (faults.sharedGrant) grants[2] = { ...grants[0], headers: grants[2].headers };
      if (faults.dropsKnown) grants.splice(1, 1);
    }
    return ok({ files: grants }, 201);
  };
  const answer = (path, { method = "GET", body, as }) => {
    const [route, query] = path.split("?");
    const [, , kind, id, action] = route.split("/");
    if (route === "/v1/workflows/drafts") {
      definition = body.definition;
      return faults.draftRefused ? no(400, "bad_request") : ok({ workflow_id: "wf", version_id: "v1" }, 201);
    }
    if (kind === "workflows") {
      if (route.endsWith("/authority-preview")) return ok({ digest: "digest", suggested_bounds: { valid_from: "a", valid_until: "b" } });
      return ok({ id: "wf", current_version_id: faults.otherVersion ? "v0" : "v1" });
    }
    if (kind === "executions" && method === "POST") return start(body);
    if (kind === "executions" && !id) {
      expect(new URLSearchParams(query).get("workflow_id")).toBe("wf");
      return ok({ items: [...runs.values()].map((run) => ({ id: run.id })) });
    }
    if (kind === "executions") {
      const run = runs.get(id);
      if (!run || (faults.runsVanish && as !== "owner")) return no(404, "not_found");
      if (action === "steps") return ok({ items: [{ step_key: run.step, status: run.status, output_preview: stored(run) }] });
      const status = run.async && run.polls++ < 2 ? "running" : run.status;
      return ok({ id, status, workflow_id: run.workflow_id, workflow_version_id: "v1", execution_authority_id: run.authority_id, input: run.input });
    }
    if (route === "/v1/files/batch-create") return slots(body.files);
    const file = files.get(id);
    if (!file) return no(404, "not_found");
    if (action === "finalize") {
      if (file.data === null) return no(404, "not_found");
      if (sha(file.data) !== body.sha256) return no(422, "sha256_mismatch");
      file.status = "ready";
    }
    return ok({ id, filename: file.filename, status: file.status, sha256: file.sha256 });
  };
  const call = async (path, options = {}) => {
    calls.push({ as: options.as, method: options.method ?? "GET", path });
    return answer(path, options);
  };
  return {
    calls, claimed, runs, files,
    call,
    session: async (path, { method, body }) => {
      calls.push({ as: "owner-browser", method, path });
      expect(body.expected_manifest_digest).toBe("digest");
      return faults.grantRefused ? no(403, "forbidden") : ok({ id: "grant" }, 201);
    },
    raw: async (path, { as, method, bytes, headers }) => {
      calls.push({ as, method, path });
      const file = files.get(path.split("/")[3]);
      if (file.status !== "pending" || headers["content-length"] !== String(file.size)) return { status: 400, code: "bad_request" };
      file.data = bytes;
      return { status: 200, code: null };
    },
    download: async (path) => {
      const file = files.get(path.split("/")[3]);
      return { status: 200, code: null, text: faults.contentMixed ? files.get("fid_1").data : file.data };
    },
    client: async (mode, request) => {
      if (faults.clientCrashes === mode) return { pid: ++pid, exit: 1, error: "fetch failed" };
      const io = {
        call: (path, options = {}) => call(path, { ...options, as: "owner" }),
        save: (value) => { store = JSON.stringify(value); },
        load: () => JSON.parse(store),
        wait: async () => {},
      };
      return { pid: faults.sameProcess ? 100 : ++pid, exit: 0, ...(await { dispatch, collect }[mode](io, request)) };
    },
    execution: (id) => claimed.push(id),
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
    // Every started run is claimed for the Engine-log check, and only the owner writes.
    expect(engine.claimed).toEqual([...engine.runs.keys()]);
    expect(engine.calls.filter((call) => call.method !== "GET").every((call) => call.as.startsWith("owner"))).toBe(true);
    expect(engine.calls.some((call) => call.method === "GET" && ["reader", "reviewer"].includes(call.as))).toBe(true);
  });

const faults = [
  [0, "startRefused", /running the ledger adjustment answered HTTP 409/],
  [0, "floatMoney", /the start response holds balance "9007199254740992" instead of "9007199254740992\.01".*the reopened step holds balance/],
  [0, "storedCentLost", /^the reopened step holds balance "9007199254740992" instead of "9007199254740992\.01"$/],
  [0, "runFails", /ended as "failed" instead of "succeeded"/],
  [0, "runsVanish", /the reviewer's GET \/v1\/executions\/run-1 answered HTTP 404 not_found/],
  [1, "draftRefused", /^drafting the workflow answered HTTP 400 bad_request$/],
  [1, "grantRefused", /^approving the workflow answered HTTP 403 forbidden$/],
  [1, "otherVersion", /the reviewer saw version v0 active instead of the approved v1/],
  [1, "startRefused", /reconciling ST-214 answered HTTP 409.*reconciling ST-215 answered HTTP 409/],
  [1, "halfUp", /ST-214: the stored total is "24\.45" instead of "24\.44".*ST-214: the stored decision is "open_for_review" instead of "approved"/],
  [1, "comparesEqual", /^ST-215: the stored decision is "approved" instead of "open_for_review"$/],
  [1, "runFails", /ST-214: the reviewer's saw run run-1 as "failed"/],
  [1, "runsVanish", /ST-215: the reviewer's GET \/v1\/executions\/run-2 answered HTTP 404/],
  [2, "clientCrashes", /^the dispatching client process ended with exit 1: fetch failed$/, "dispatch"],
  [2, "clientCrashes", /^the reconnecting client process ended with exit 1: fetch failed$/, "collect"],
  [2, "startRefused", /dispatching dock-a answered HTTP 409.*instead of 202 with an ID/],
  [2, "asyncBlocks", /dispatching dock-a answered HTTP 200.*instead of 202 with an ID/],
  [2, "sameId", /both dispatches returned the same execution ID run-1/],
  [2, "sameProcess", /one process 100 both dispatched and collected/],
  [2, "swapsResults", /dock-a: the reconnected client's result is \{"dock":"dock-a","total":13\} instead of \{"dock":"dock-a","total":7\}/],
  [2, "runFails", /dock-b: the reconnected client's saw run run-2 as "failed"/],
  [2, "runsVanish", /dock-a: the reviewer's GET \/v1\/executions\/run-1 answered HTTP 404/],
  [2, "replayStartsRun", /replaying dock-a answered execution run-3.*the reviewer listed 3 runs/],
  [2, "replayUnmarked", /^replaying dock-a answered execution run-1 with idempotent_replay null instead of run-1 with true$/],
  [3, "batchRefused", /^the mixed batch answered HTTP 400 bad_request$/],
  [3, "dropsKnown", /^the mixed batch returned 2 entries for 3 positions$/],
  [3, "ignoresDedup", /position 1 \(known bytes\) returned .* instead of the existing file fid_1/],
  [3, "groupsKnownFirst", /position 1 \(known bytes\) returned .*position 0 \(new bytes\) returned .* instead of an upload grant/],
  [3, "swapsNew", /position 0 was granted content-length .*position 0: the reader saw "QA14518 second new/],
  [3, "sharedGrant", /the new positions do not have separate grants/],
  [3, "contentMixed", /^position 0: the reader downloaded "Synthetic established.*position 2: the reader downloaded "Synthetic established/s],
];
for (const [index, fault, message, value = true] of faults)
  test(`AC-${index + 1}: ${ids[index]} fails on ${fault}${value === true ? "" : ` (${value})`}`, async () => {
    const { row } = await run(index, { [fault]: value });
    expect(row.status).toBe("failed");
    expect(row.actual).toMatch(message);
  });

test("AC-3: a third run hidden behind a correct replay answer still fails", async () => {
  const { row } = await run(2, { replayStartsRun: true, replayHidesRun: true });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/^after the replay the reconnected client listed 3 runs .*the reviewer listed 3 runs/);
});

test("AC-1: the expected amount is one a JavaScript number cannot hold", () => {
  expect(String(Number(ADJUSTED.balance))).not.toBe(ADJUSTED.balance);
});

test("AC-3: the client runs as two processes that share only the receipts file and keep the key out of it", async () => {
  const engine = world();
  engine.call("/v1/workflows/drafts", { as: "owner", method: "POST", body: { definition: {
    steps: [{ id: "tally", expression: "return { total: input.input.crates.length };" }],
  } } });
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (request) => {
    expect(request.headers.get("authorization")).toBe("Bearer synthetic-key");
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : undefined;
    const reply = await engine.call(url.pathname + url.search, { as: "owner", method: request.method, body });
    return Response.json(reply.body, { status: reply.status });
  } });
  const dir = await mkdtemp(join(tmpdir(), "qa14518-client-"));
  const file = join(dir, "receipts.json");
  const client = async (mode, request) => {
    const child = Bun.spawn(["node", `${DIR}/client.mjs`, mode, file], {
      stdin: new Blob([JSON.stringify({ ...request, base: `http://127.0.0.1:${server.port}`, key: "synthetic-key" })]),
      stdout: "pipe", stderr: "pipe",
    });
    const [exit, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    return { exit, ...JSON.parse(stdout) };
  };
  try {
    const jobs = JOBS.map(({ dock, crates }) => ({ source: "saved", workflow_id: "wf", input: { dock, crates }, async: true, idempotency_key: dock }));
    const sent = await client("dispatch", { jobs });
    expect(sent.exit).toBe(0);
    expect(sent.receipts.map((receipt) => [receipt.http, receipt.execution_id])).toEqual([[202, "run-1"], [202, "run-2"]]);
    expect(await readFile(file, "utf8")).not.toContain("synthetic-key");
    const read = await client("collect", { workflow_id: "wf", step: "tally" });
    expect(read.exit).toBe(0);
    expect(read.pid).not.toBe(sent.pid);
    expect(read.runs.map((row) => [row.id, row.status])).toEqual([["run-1", "succeeded"], ["run-2", "succeeded"]]);
    expect(read.runs[0].statuses).toEqual(["running", "succeeded"]);
    expect(read.listed.ids).toEqual(["run-1", "run-2"]);
    expect(sent.http).toEqual([1, 2].map(() => ({ method: "POST", path: "/v1/executions", as: "client-dispatch", status: 202 })));
  } finally {
    await server.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
});
