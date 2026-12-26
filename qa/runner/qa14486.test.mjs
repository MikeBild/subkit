import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { CAP, ORIGINAL, REPLACEMENT, definition, exercise, expected, ids, judge } from "../cli/qa14486/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14486-cli";
const digest = (content) => createHash("sha256").update(content).digest("hex");
// The spec's AC number of each automated journey (AC-2 is out of scope per the answer on #1649).
const criterion = ["AC-1", "AC-3", "AC-4"];

for (const [index, id] of ids.entries()) {
  test(`${criterion[index]}/AC-5: ${id} is automated in the launcher suite that --only selects`, () => {
    expect(journey(id)?.status).toBe("automated");
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).expected).toBe(expected[index]);
    expect(journey(id).source.path).toBe("qa/cli/qa14486/cases.mjs");
    const suite = catalog.suites[suiteName];
    expect(suite.cases).toContain(id);
    expect(suite.subjects).toContain("main");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("AC-1/AC-3/AC-4: the launcher suite runs local.sh and lists exactly the three journeys", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.platform).toBe("linux-x64");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14486/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.cleanupReceipt).toBe(true);
});

test("AC-2 scope: cli-reopen-transformed-business-output stays spec-only until #597 is concrete", () => {
  const row = journey("cli-reopen-transformed-business-output");
  expect(row.status).toBe("spec-only");
  expect(row.suite).toBeUndefined();
  expect(Object.values(catalog.suites).some((suite) => suite.cases?.includes(row.id))).toBe(false);
});

// ---- In-memory Engine, CLI and connector target behind the ports ----

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function world(faults = {}) {
  let sequence = 0;
  const executions = new Map();
  const files = new Map();
  const workflows = new Map();
  const disk = new Map();
  const claimed = [];
  const streams = [];
  let holding = false;
  let released = null;
  const releasedAt = new Promise((resolve) => (released = resolve));
  const checksum = (body) => digest(JSON.stringify(body)).slice(0, 16);
  const run = (stdout, calls = [], exit = 0, stderr = "") => ({ exit, stdout, stderr, calls });
  const event = (type, id) => JSON.stringify({ type, execution_id: id });

  // The saved follow workflow: held at its request step until the receiver releases it.
  const startExecution = (workflowId) => {
    const id = UUID(++sequence);
    const row = { id, workflow_id: workflowId, status: "running" };
    executions.set(id, row);
    if (faults.duplicateExecution) executions.set(UUID(++sequence), { id: UUID(sequence), workflow_id: workflowId, status: "succeeded" });
    holding = true;
    releasedAt.then(() => {
      if (row.status === "running") row.status = faults.finishesFailed ? "failed" : "succeeded";
    });
    return row;
  };

  const spawnCli = (args) => {
    const [group, verb, workflowId] = args;
    if (group !== "workflows" || verb !== "run" || !args.includes("--follow")) throw new Error("unexpected spawn " + args.join(" "));
    if (faults.runFails) return { done: Promise.resolve(run("", [], 1, "forbidden")) };
    const row = startExecution(workflowId);
    const stderr = `execution ${row.id} queued in dev — following\n`;
    const done = new Promise((resolve) => {
      const stream = {
        cut: () => {
          if (faults.cutCancels) row.status = "aborted";
          if (faults.followerReconnects) releasedAt.then(() => resolve(run(event("execution.succeeded", row.id) + "\n", [], 0, stderr)));
          else resolve(run(event("execution.started", row.id) + "\n", [], 1, stderr + "error: stream closed\n"));
        },
      };
      if (!faults.noStream) streams.push(stream);
      else releasedAt.then(() => resolve(run(event("execution.succeeded", row.id) + "\n", [], 0, stderr)));
    });
    return { done };
  };

  const cli = async (args) => {
    const [group, verb, ...rest] = args;
    if (group === "executions" && verb === "tail") {
      const row = executions.get(rest[0]);
      if (!row || faults.tailFails) return run("", [], 1, "execution not found");
      const lines = [event("execution.started", row.id), event("step.completed", row.id)];
      if (!faults.tailWithoutTerminal) lines.push(event(`execution.${row.status}`, row.id));
      if (faults.tailRepeatsTerminal) lines.push(event(`execution.${row.status}`, row.id));
      return run(lines.join("\n") + "\n", [{ method: "GET", path: `/v1/executions/${row.id}/stream`, status: 200 }], row.status === "succeeded" ? 0 : 1);
    }
    if (group === "files" && verb === "upload") {
      const id = `fid_${++sequence}`;
      const bytes = disk.get(rest[0]);
      files.set(id, [{ version: 1, current: true, bytes }]);
      return run(JSON.stringify({ id, size_bytes: bytes.length }), [{ method: "POST", path: "/v1/files/inline", status: 201 }]);
    }
    if (group === "files" && verb === "replace") {
      const [id, path] = rest;
      const call = (status) => [{ method: "POST", path: `/v1/files/${id}/replace`, status }];
      if (faults.capRefused) return run(JSON.stringify({ code: "payload_too_large" }), call(413), 1, "error: payload too large");
      let bytes = disk.get(path);
      if (faults.truncated) bytes = bytes.subarray(0, bytes.length - 1);
      if (faults.newFileId) {
        const other = `fid_${++sequence}`;
        files.set(other, [{ version: 1, current: true, bytes }]);
        return run(JSON.stringify({ id: other, size_bytes: bytes.length }), call(200));
      }
      const history = files.get(id);
      if (faults.historyOverwritten) history[0].bytes = bytes;
      else {
        for (const row of history) row.current = false;
        history.unshift({ version: history.length + 1, current: true, bytes });
      }
      return run(JSON.stringify({ id, size_bytes: bytes.length }), call(200));
    }
    if (group === "workflows" && verb === "update") {
      const id = rest[0];
      const body = JSON.parse(disk.get(rest[rest.indexOf("--file") + 1]).toString());
      const workflow = workflows.get(id);
      if (faults.updateFails) return run("", [], 1, "conflict");
      const sum = checksum(body);
      const answer = faults.updateAnswersOtherId ? UUID(999) : id;
      if (faults.identicalRotates || sum !== workflow.history[0].checksum) {
        const version = workflow.history[0].version + 1;
        workflow.history.unshift({ id: UUID(++sequence), version, checksum: sum });
        if (faults.changeAddsTwo && sum !== workflow.history[1].checksum) workflow.history.unshift({ id: UUID(++sequence), version: version + 1, checksum: sum });
      }
      if (faults.historyReordered && workflow.history.length > 1) workflow.history.reverse();
      return run(JSON.stringify({ id: answer }), [{ method: "PUT", path: `/v1/workflows/${id}`, status: 200 }]);
    }
    throw new Error("unexpected CLI " + args.join(" "));
  };

  const request = async (path, { method = "GET", body } = {}) => {
    if (path === "/v1/connectors" && method === "POST") return { id: `con_${++sequence}`, ...body };
    if (path === "/v1/workflows" && method === "POST") {
      const id = UUID(++sequence);
      workflows.set(id, { body, history: [{ id: UUID(++sequence), version: 1, checksum: checksum(body) }] });
      return { id, current_version_id: workflows.get(id).history[0].id, ...body };
    }
    if (path.includes("/authority-preview")) return { digest: "sha256:synthetic", suggested_bounds: {} };
    if (path === "/v1/executions?limit=50") return { items: [...executions.values()].map((row) => ({ ...row })) };
    if (path.startsWith("/v1/executions/")) return { ...executions.get(path.slice("/v1/executions/".length)) };
    const history = path.match(/^\/v1\/workflows\/([^/]+)\/history$/);
    if (history) return { items: workflows.get(history[1]).history.map((row) => ({ ...row, definition: {} })) };
    const versions = path.match(/^\/v1\/files\/([^/]+)\/versions$/);
    if (versions) return { items: files.get(versions[1]).map(({ version, current }) => ({ version, current, size_bytes: 0 })) };
    throw new Error("unexpected request " + method + " " + path);
  };

  const bytes = async (path) => {
    const current = path.match(/^\/v1\/files\/([^/]+)\/content$/);
    const versioned = path.match(/^\/v1\/files\/([^/]+)\/versions\/(\d+)\/content$/);
    const history = files.get((current ?? versioned)[1]);
    const row = current ? history.find((entry) => entry.current) : history.find((entry) => entry.version === Number(versioned[2]));
    if (!row) return { status: 404, size: 0, sha256: digest("") };
    return { status: 200, size: row.bytes.length, sha256: digest(row.bytes) };
  };

  const ports = {
    cli,
    spawnCli,
    cutStreams: () => {
      const open = streams.splice(0);
      for (const stream of open) stream.cut();
      return open.length;
    },
    request,
    bytes,
    session: async () => ({ id: "authority" }),
    receiver: {
      url: "http://127.0.0.1:39999",
      received: [],
      holding: () => holding,
      release: () => {
        holding = false;
        released();
      },
    },
    until: async (read, accept) => {
      let value;
      for (let attempt = 0; attempt < 5; attempt++) {
        value = await read();
        if (accept(value)) return value;
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
      return value;
    },
    file: (name, content) => {
      disk.set(name, Buffer.from(content));
      return name;
    },
    digest,
    execution: (id) => claimed.push(id),
  };
  return { ports, claimed, workflows };
}

const verdict = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

// ---- AC-1: reopen the observation after the CLI stream was cut ----

test("AC-1: an execution that survives the cut stream and a fresh tail with one succeeded event passes", async () => {
  const state = world();
  const result = judge(0, await exercise(0, state.ports));
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.cut).toBe(1);
  expect(result.observation.follower.exit).not.toBe(0);
  expect(result.observation.follower.terminalEvents).toEqual([]);
  expect(result.observation.afterCut).toEqual([{ id: result.observation.executionId, status: "running" }]);
  expect(state.claimed).toEqual([result.observation.executionId]);
});

test("AC-1: a cut stream that cancels the execution fails with the observed status", async () => {
  const result = await verdict(0, { cutCancels: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("losing the CLI stream ended the held execution as aborted");
  expect(result.actual).toContain("finished as aborted instead of succeeded");
});

test("AC-1: a fresh tail without the terminal event, with two of them or with a nonzero exit fails", async () => {
  expect((await verdict(0, { tailWithoutTerminal: true })).actual).toContain("terminal events [] instead of one execution.succeeded");
  expect((await verdict(0, { tailRepeatsTerminal: true })).actual).toContain("[execution.succeeded,execution.succeeded]");
  expect((await verdict(0, { tailFails: true })).actual).toContain("executions tail");
});

test("AC-1: an execution that ends failed after the release fails", async () => {
  const result = await verdict(0, { finishesFailed: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("finished as failed instead of succeeded");
});

test("AC-1: a second saved execution for the workflow fails", async () => {
  const result = await verdict(0, { duplicateExecution: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("lists 2 executions of the workflow instead of one");
});

test("AC-1: a run without an open stream to cut is not counted as a lost stream", async () => {
  const result = await verdict(0, { noStream: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("no open execution stream");
});

test("AC-1: a run the CLI cannot start fails with its exit code", async () => {
  const result = await verdict(0, { runFails: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("exit 1");
});

test("AC-1: a follower that reconnects on its own does not block the journey", async () => {
  const result = await exercise(0, world({ followerReconnects: true }).ports).then((seen) => judge(0, seen));
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.follower.exit).toBe(0);
}, 30000);

// ---- AC-3: replace at the exact inline byte cap and keep the history ----

test("AC-3: the replacement is exactly 5 MiB of position-dependent synthetic bytes", () => {
  expect(CAP).toBe(5 * 1024 * 1024);
  expect(REPLACEMENT.length).toBe(5_242_880);
  expect(digest(REPLACEMENT.subarray(1))).not.toBe(digest(REPLACEMENT.subarray(0, -1)));
});

test("AC-3: a 5 MiB replacement on the original id with the earlier version intact passes", async () => {
  const result = await verdict(1);
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.current).toEqual({ status: 200, size: CAP, sha256: digest(REPLACEMENT) });
  expect(result.observation.earlier).toEqual({ status: 200, size: ORIGINAL.length, sha256: digest(ORIGINAL) });
  expect(result.observation.replace.statuses).toEqual([200]);
});

test("AC-3: a refused replacement at the cap fails with its HTTP status", async () => {
  const result = await verdict(1, { capRefused: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain(`files replace with exactly ${CAP} bytes exited 1 (HTTP 413`);
});

test("AC-3: a truncated replacement fails on the current bytes", async () => {
  const result = await verdict(1, { truncated: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain(`with ${CAP - 1} bytes`);
});

test("AC-3: a replacement under a new file id fails", async () => {
  const result = await verdict(1, { newFileId: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("instead of the original");
});

test("AC-3: a replacement that overwrites the earlier version fails", async () => {
  const result = await verdict(1, { historyOverwritten: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("instead of current version 2 above version 1");
  expect(result.actual).toContain(`instead of the ${ORIGINAL.length}-byte original`);
});

// ---- AC-4: reapply an identical definition without rotating the version ----

test("AC-4: an identical resave keeps the history and one transform edit adds exactly one version", async () => {
  const result = await verdict(2);
  expect(result.status, result.actual).toBe("passed");
  expect(result.observation.afterSame).toEqual(result.observation.before);
  expect(result.observation.afterChange.length).toBe(2);
  expect(result.observation.afterChange[0].version).toBe(2);
  expect(definition("revised").steps[0].expression).not.toBe(definition().steps[0].expression);
});

test("AC-4: an identical resave that rotates the version fails", async () => {
  const result = await verdict(2, { identicalRotates: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("reapplying the identical definition changed the history");
});

test("AC-4: a transform edit that adds two versions fails", async () => {
  const result = await verdict(2, { changeAddsTwo: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("left 3 revisions instead of exactly 2");
});

test("AC-4: an update that answers another workflow id or fails is reported", async () => {
  expect((await verdict(2, { updateAnswersOtherId: true })).actual).toContain(`answered workflow ${UUID(999)}`);
  expect((await verdict(2, { updateFails: true })).actual).toContain("exited 1 (conflict)");
});

test("AC-4: a history that loses its newest-first order fails", async () => {
  const result = await verdict(2, { historyReordered: true });
  expect(result.status).toBe("failed");
  expect(result.actual).toContain("rewrote the earlier history");
});
