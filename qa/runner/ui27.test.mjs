import { expect, test } from "bun:test";
import { exercise, expected, ids, judge, LIMIT_ALLOWED, LIMIT_REFUSED, LOGS } from "../cli/ui27/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const id = "cli-runtime-log-window-recovers-after-limit-overflow";
const journey = catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-ui27-cli";

test(`AC-1/AC-2: ${id} is automated in the launcher suite that --only selects`, () => {
  expect(ids).toEqual([id]);
  expect(journey?.status).toBe("automated");
  expect(journey.suite).toBe(suiteName);
  expect(journey.criteria).toEqual([expected[0]]);
  expect(journey.expected).toBe(expected[0]);
  expect(journey.source.path).toBe("qa/cli/ui27/cases.mjs");
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/ui27/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
  expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
});

test(`Rules: ${id} journey text is English`, () => {
  expect(germanTextLines(JSON.stringify(journey, null, 1))).toEqual([]);
});

// ---- In-memory Engine log ring behind the ports ----

function world(faults = {}) {
  const ring = [];
  let clock = 1_800_000_000_000;
  let sequence = 0;
  const workflows = new Map();
  const log = (path, status, extra = {}) =>
    ring.push({ ts: ++clock, level: "info", module: "http", action: "request.completed", fields: { method: "GET", path, status, ...extra } });
  // The documented tail: limit at most 2000, 400 bad_request otherwise, entries filtered by since/module/action.
  const tail = (query) => {
    const limit = Number(query.get("limit"));
    const cap = faults.capRaised ? 5000 : faults.capLowered ? 1999 : 2000;
    if (!Number.isInteger(limit) || limit < 1 || limit > cap) {
      const body = { code: faults.wrongCode ? "internal" : "bad_request", message: "limit: too big" };
      if (faults.refusalWithEntries) body.entries = [ring[0]];
      return { status: faults.refusalAs500 ? 500 : 400, body };
    }
    const since = Number(query.get("since") ?? 0);
    const entries = ring
      .filter((row) => row.ts >= since && row.module === query.get("module") && row.action === query.get("action"))
      .filter((row) => !(faults.dropControlled && row.fields.path.startsWith("/v1/workflows/")))
      .slice(0, limit);
    return { status: 200, body: { entries, next_since_ms: clock, capacity: 5000, size: ring.length } };
  };
  const option = (args, name) => args[args.indexOf(name) + 1];
  const cli = async (args) => {
    if (args[0] !== "logs") throw new Error("unexpected CLI " + args.join(" "));
    const query = new URLSearchParams({ since: option(args, "--since"), limit: option(args, "--limit"), module: option(args, "--module"), action: option(args, "--action") });
    const answer = tail(query);
    log(LOGS, answer.status);
    const calls = [{ method: "GET", path: LOGS, status: answer.status, ...(answer.status >= 400 ? { code: answer.body.code } : {}) }];
    if (answer.status !== 200) {
      const stdout = faults.refusedCliPrints ? JSON.stringify(ring[0]) + "\n" : "";
      return { exit: faults.refusedCliExitsZero ? 0 : 1, stdout, stderr: `${answer.body.code}: ${answer.body.message}`, calls };
    }
    let entries = answer.body.entries;
    if (faults.cliHidesControlled) entries = entries.filter((row) => !row.fields.path.startsWith("/v1/workflows/"));
    if (faults.cliPrettyPrints) return { exit: 0, stdout: entries.map((row) => `${row.ts} ${row.level} http: ${row.fields.path}`).join("\n"), stderr: "", calls };
    return { exit: 0, stdout: entries.map((row) => JSON.stringify(row) + "\n").join(""), stderr: "", calls };
  };
  const request = async (path, { method = "GET", body, as } = {}) => {
    if (path === "/v1/workflows" && method === "POST") {
      const row = { id: `wf_${++sequence}`, ...body };
      workflows.set(row.id, row);
      log(path, 201);
      return row;
    }
    if (path.startsWith("/v1/workflows/") && method === "GET") {
      const row = workflows.get(path.slice("/v1/workflows/".length));
      log(faults.controlledElsewhere ? "/v1/workflows" : path, row ? 200 : 404, { as });
      if (!row) throw new Error("GET " + path + " HTTP 404");
      return row;
    }
    throw new Error("unexpected request " + method + " " + path);
  };
  const probe = async (path, { as } = {}) => {
    const url = new URL(path, "http://engine.invalid");
    if (url.pathname !== LOGS) throw new Error("unexpected probe " + path);
    const answer = tail(url.searchParams);
    log(LOGS, answer.status, { as });
    if (faults.readerSeesOther && answer.status === 200)
      return { status: 200, body: { ...answer.body, entries: answer.body.entries.filter((row) => !row.fields.path.startsWith("/v1/workflows/")) } };
    return answer;
  };
  return { ports: { cli, request, probe, now: () => clock }, ring };
}

const verdict = async (faults) => judge(0, await exercise(0, world(faults).ports));

test("AC-1: refusal at 2001, the controlled entry at 2000 and the reader's identical readback pass", async () => {
  const result = await verdict();
  expect(result.status, result.actual).toBe("passed");
  const seen = result.observation;
  expect(seen.refused.cli.calls.map((row) => [row.status, row.code])).toEqual([[400, "bad_request"]]);
  expect(seen.refused.cli.printed).toBe(0);
  expect(seen.refused.reader).toEqual({ status: 400, code: "bad_request", entries: 0 });
  expect(seen.recovered.cli.entry.path).toBe(seen.controlled.path);
  expect(seen.recovered.reader.entry).toEqual(seen.recovered.cli.entry);
  expect(LIMIT_REFUSED).toBe(2001);
  expect(LIMIT_ALLOWED).toBe(2000);
});

test("AC-1: an Engine that accepts limit 2001 fails on the CLI and on the reader", async () => {
  const result = await verdict({ capRaised: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("limit 2001 answered the CLI HTTP 200");
  expect(result.actual).toContain("limit 2001 answered the reader HTTP 200");
});

test("AC-1: a refusal with another error code or status fails", async () => {
  expect((await verdict({ wrongCode: true })).actual).toContain('HTTP 400 "internal" instead of 400 bad_request');
  expect((await verdict({ refusalAs500: true })).actual).toContain("HTTP 500");
});

test("AC-1: a refusal that still returns or prints log entries fails", async () => {
  expect((await verdict({ refusalWithEntries: true })).actual).toContain("reader's refused answer carried 1 log entries");
  expect((await verdict({ refusedCliPrints: true })).actual).toContain("refused CLI request printed 1 rows");
});

test("AC-1: a refused CLI request that exits 0 fails", async () => {
  const result = await verdict({ refusedCliExitsZero: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("refused CLI request exited 0");
});

test("AC-1: an Engine that also refuses limit 2000 fails", async () => {
  const result = await verdict({ capLowered: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("limit 2000 answered the CLI HTTP 400");
  expect(result.actual).toContain("limit 2000 answered the reader HTTP 400");
});

test("AC-1: a window without the controlled entry fails", async () => {
  const result = await verdict({ dropControlled: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("limit 2000 CLI window lacks the controlled entry");
  expect(result.actual).toContain("reader's limit 2000 window lacks the controlled entry");
});

test("AC-1: a controlled entry the CLI hides, or the reader cannot read back, fails", async () => {
  expect((await verdict({ cliHidesControlled: true })).actual).toContain("limit 2000 CLI window lacks the controlled entry");
  const reader = await verdict({ readerSeesOther: true });
  expect(reader.status).toBe("failed");
  expect(reader.actual).toContain("reader's limit 2000 window lacks the controlled entry");
});

test("AC-1: an entry logged under another path does not count as the controlled entry", async () => {
  const result = await verdict({ controlledElsewhere: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("lacks the controlled entry");
});

test("AC-1: CLI output that is not the --json window fails with the unreadable lines", async () => {
  const result = await verdict({ cliPrettyPrints: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("printed lines that are not JSON log entries");
});
