import { expect, test } from "bun:test";
import { CHOSEN, FROM, OTHER, TO, exercise, expected, ids, judge, view } from "../cli/qa14507/cases.mjs";
import catalog from "../journeys/catalog.json";
import { germanTextLines } from "../../apps/engine/scripts/audit/german-text.ts";
import { selectedCases } from "./core/plan.ts";

const journey = (id) => catalog.journeys.find((row) => row.id === id);
const suiteName = "launcher-qa14507-cli";

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} is registered in the launcher suite that --only selects`, () => {
    expect(["automated", "known-failing"]).toContain(journey(id)?.status);
    expect(journey(id).suite).toBe(suiteName);
    expect(journey(id).criteria).toEqual([expected[index]]);
    expect(journey(id).source.path).toBe("qa/cli/qa14507/cases.mjs");
    expect(selectedCases(catalog, suiteName, { kind: "main" }, [id])).toEqual([id]);
  });

  test(`Rules: ${id} journey text is English`, () => {
    expect(germanTextLines(JSON.stringify(journey(id), null, 1))).toEqual([]);
  });
}

test("Rules: the suite is a main launcher with a cleanup receipt and lists every case", () => {
  const suite = catalog.suites[suiteName];
  expect(suite.kind).toBe("launcher");
  expect(suite.command).toEqual(["bash", "qa/cli/qa14507/local.sh"]);
  expect(suite.cases).toEqual(ids);
  expect(suite.subjects).toContain("main");
  expect(suite.cleanupReceipt).toBe(true);
});

// ---- In-memory pair of Engines and CLIs behind the ports ----

const STARTING_DEFAULT = "inbox";

function world(faults = {}) {
  let sequence = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const workspaces = {};
  for (const on of ["primary", "comparison"]) workspaces[on] = { items: [], defaults: new Map() };
  // A leak between workspaces: the comparison workspace also sees the primary workspace's items.
  const visible = (on) =>
    faults.workspaceLeak && on === "comparison"
      ? [...workspaces.comparison.items, ...workspaces.primary.items]
      : workspaces[on].items;
  const defaultOf = (on, as) =>
    faults.defaultIsWorkspaceWide
      ? (workspaces[on].shared ?? STARTING_DEFAULT)
      : (workspaces[on].defaults.get(as) ?? STARTING_DEFAULT);
  const setDefault = (on, as, category) => {
    workspaces[on].defaults.set(as, category);
    workspaces[on].shared = category;
  };
  const listed = (on, category) =>
    visible(on).filter(
      (item) =>
        item.state === "collected" &&
        (item.category === category || (faults.listAddsStartingDefault && item.category === STARTING_DEFAULT)),
    );
  const find = (on, id) => visible(on).find((item) => item.id === id);
  const json = (status, body) => ({ status, body });

  const http = (path, { on, as, method = "GET", body }) => {
    const url = new URL(path, "http://engine");
    if (url.pathname === "/v1/intake/default-category") {
      const category = faults.httpDefaultStale && as === "collector" ? STARTING_DEFAULT : defaultOf(on, as);
      return json(200, { category });
    }
    if (url.pathname === "/v1/intake/items" && method === "POST") {
      const item = {
        id: uuid(),
        version: 1,
        state: "collected",
        category: body.category,
        title: body.title,
        original_snapshot: { title: body.title, body: body.body, origin: "note", captured_at: body.captured_at },
        collected_by: { kind: "user", id: as },
      };
      workspaces[on].items.push(item);
      return json(201, item);
    }
    if (url.pathname === "/v1/intake/items") {
      return json(200, { items: listed(on, url.searchParams.get("category")) });
    }
    const id = url.pathname.split("/").pop();
    const item = find(on, id);
    return item ? json(200, item) : json(404, { code: "not_found" });
  };

  const cli = (args, { on, as }) => {
    const [, verb, ...rest] = args;
    const option = (name) => rest[rest.indexOf(name) + 1];
    const out = (body) => ({ exit: 0, stdout: JSON.stringify(body), stderr: "", calls: [] });
    const fail = (message) => ({ exit: 1, stdout: "", stderr: message, calls: [] });
    if (verb === "default") {
      if (faults.cliDefaultFails) return fail("default failed");
      setDefault(on, as, option("--category"));
      return out({ category: option("--category") });
    }
    if (verb === "list") {
      const category = rest.includes("--category")
        ? option("--category")
        : faults.listIgnoresDefault
          ? STARTING_DEFAULT
          : defaultOf(on, as);
      return out({ category, items: listed(on, category).map((item) => ({ id: item.id, title: item.title })) });
    }
    if (verb === "move") {
      if (faults.moveFails) return fail("move failed");
      const item = find(on, option("--item"));
      const target = option("--category");
      if (faults.moveCopies) {
        const copy = { ...item, id: uuid(), category: target };
        workspaces[on].items.push(copy);
        return out(copy);
      }
      if (!faults.moveIgnored) item.category = target;
      item.version += 1;
      if (faults.moveRenames) item.title = `${item.title} (moved)`;
      if (faults.moveRewritesOriginal) item.original_snapshot = { ...item.original_snapshot, body: "rewritten" };
      const sibling = visible(on).find((row) => row.id !== item.id && row.category === FROM);
      if (sibling && faults.moveTakesSibling) sibling.category = target;
      if (sibling && faults.moveTouchesSibling) sibling.version += 1;
      return out({ id: item.id, category: item.category, state: item.state, version: item.version });
    }
    return fail(`unknown command ${args.join(" ")}`);
  };

  return {
    ports: {
      workspaces: ["primary", "comparison"],
      cli: async (args, options) => cli(args, options),
      probe: async (path, options) => http(path, options),
      request: async (path, options) => {
        const { status, body } = http(path, options);
        if (status >= 300) throw new Error(`HTTP ${status}`);
        return body;
      },
    },
    workspaces,
  };
}

const runCase = async (index, faults) => judge(index, await exercise(index, world(faults).ports));

test("AC-1: a personal default that scopes each member's unfiltered list in both workspaces passes", async () => {
  const row = await runCase(0, {});
  expect(row.actual).toBeUndefined();
  expect(row.status).toBe("passed");
  expect(row.observation.workspaces.map((workspace) => workspace.on)).toEqual(["primary", "comparison"]);
  expect(row.observation.workspaces[0].collectorList.category).toBe(CHOSEN);
  expect(row.observation.workspaces[0].peerList.category).toBe(OTHER);
  // The starting default holds an item, so a list that ignores the change is visible.
  expect(row.observation.workspaces[0].decoyId).toBeTruthy();
});

for (const [fault, pattern] of [
  ["defaultIsWorkspaceWide", /peer’s unfiltered intake list used category "release-research"/],
  ["listIgnoresDefault", /collector’s unfiltered intake list used category "inbox"/],
  ["listAddsStartingDefault", /collector’s unfiltered intake list held .*must not appear/],
  ["httpDefaultStale", /HTTP read the collector’s default as "inbox"/],
  ["cliDefaultFails", /`intake default --category release-operations` exited 1/],
  ["workspaceLeak", /comparison: reads showed .* from the primary workspace/],
]) {
  test(`AC-1: ${fault} fails the personal default journey`, async () => {
    const row = await runCase(0, { [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.expected).toBe(expected[0]);
    expect(row.actual).toMatch(pattern);
  });
}

test("AC-2: a move that keeps ID, title and original and leaves the neighbour passes in both workspaces", async () => {
  const row = await runCase(1, {});
  expect(row.actual).toBeUndefined();
  expect(row.status).toBe("passed");
  const primary = row.observation.workspaces[0];
  expect(primary.after.item.category).toBe(TO);
  expect(primary.peerSource.ids).toEqual([primary.siblingId]);
});

for (const [fault, pattern] of [
  ["moveCopies", /HTTP read of "untriaged-project" held .*expected only|CLI list of "reviewed-project" held/],
  ["moveIgnored", /moved item is in category "untriaged-project"/],
  ["moveRenames", /moved item’s title changed/],
  ["moveRewritesOriginal", /moved item’s original changed/],
  ["moveTakesSibling", /neighbouring item changed/],
  ["moveTouchesSibling", /neighbouring item changed/],
  ["moveFails", /`intake move --item .* --category reviewed-project` exited 1/],
  ["workspaceLeak", /comparison: reads showed .* from the primary workspace/],
]) {
  test(`AC-2: ${fault} fails the move journey`, async () => {
    const row = await runCase(1, { [fault]: true });
    expect(row.status).toBe("failed");
    expect(row.expected).toBe(expected[1]);
    expect(row.actual).toMatch(pattern);
  });
}

test("Given: a run in fewer than two workspaces fails instead of passing", () => {
  const row = judge(0, { workspaces: [] });
  expect(row.status).toBe("failed");
  expect(row.actual).toMatch(/expected two separate workspaces/);
});

test("view keeps identity, place, title, original, state and version", () => {
  expect(
    view({ id: "a", category: "c", title: "t", original_snapshot: { body: "b" }, state: "collected", version: 2, x: 1 }),
  ).toEqual({ id: "a", category: "c", title: "t", original: { body: "b" }, state: "collected", version: 2 });
  expect(view(null)).toBeNull();
});
