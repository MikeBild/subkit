import { describe, expect, test } from "bun:test";
import { type JourneyStatus, parseCatalog } from "./catalog.ts";
import {
  LOST_VERDICT_MARKER,
  listedSuites,
  lostVerdictBody,
  nextVerdictState,
  parseVerdictState,
  type VerdictReport,
  type VerdictState,
} from "./lost-verdicts.ts";
import { publicProblem } from "./publication.ts";

const url = (run: number) => `https://github.com/MikeBild/subkit/actions/runs/${run}`;

/** One suite per entry, with one journey per status: `api` gets `api-1`, `api-2` and so on. */
const catalogOf = (suites: Record<string, readonly JourneyStatus[]>) =>
  parseCatalog({
    schemaVersion: 1,
    product: "MikeBild/subkit",
    suites: Object.fromEntries(
      Object.entries(suites).map(([name, statuses]) => [
        name,
        {
          kind: "receipt",
          platform: "linux-x64",
          command: ["true"],
          budgetMinutes: 1,
          subjects: ["main"],
          cases: statuses.map((_, index) => `${name}-${index + 1}`),
        },
      ]),
    ),
    journeys: Object.entries(suites).flatMap(([name, statuses]) =>
      statuses.map((status, index) => ({
        id: `${name}-${index + 1}`,
        surface: "http",
        status,
        suite: name,
        ...(status === "known-failing" ? { issue: 1 } : {}),
      })),
    ),
  });

const catalog = catalogOf({
  api: ["automated", "automated"],
  cli: ["known-failing"],
  mixed: ["automated", "blocked"],
  parked: ["blocked"],
});

const report = (
  suite: string,
  outcome: string,
  cases: Record<string, string>,
  reason = "A journey was blocked by its environment",
): VerdictReport => ({
  suite,
  outcome,
  reason,
  cases: Object.entries(cases).map(([id, status]) => ({ id, status })),
});

const runs = (
  steps: readonly { planned: readonly string[]; reports: readonly VerdictReport[] }[],
  using = catalog,
): VerdictState =>
  steps.reduce<VerdictState | null>(
    (previous, step, index) =>
      nextVerdictState(previous, { catalog: using, runUrl: url(index + 1), ...step }),
    null,
  )!;

const apiBlocked = {
  planned: ["api"],
  reports: [report("api", "blocked", { "api-1": "passed", "api-2": "blocked" })],
};
const apiPassed = {
  planned: ["api"],
  reports: [report("api", "passed", { "api-1": "passed", "api-2": "passed" })],
};
const names = (state: VerdictState) => listedSuites(state).map((entry) => entry.suite);

describe("suites without a verdict (#1788)", () => {
  test("lists a suite from the second run in a row on, with the journeys that lack a verdict", () => {
    expect(names(runs([apiBlocked]))).toEqual([]);
    expect(listedSuites(runs([apiBlocked, apiBlocked, apiBlocked]))).toEqual([
      {
        suite: "api",
        runs: 3,
        firstRunUrl: url(1),
        journeys: ["api-2"],
        reason: "A journey was blocked by its environment",
      },
    ]);
  });

  test("a verdict in between starts the count again, a regression is a verdict", () => {
    const failed = {
      planned: ["api"],
      reports: [report("api", "regression", { "api-1": "failed", "api-2": "blocked" })],
    };
    expect(names(runs([apiBlocked, apiPassed, apiBlocked]))).toEqual([]);
    expect(names(runs([apiBlocked, failed, apiBlocked]))).toEqual([]);
  });

  test("a run that does not plan the suite neither counts nor clears it", () => {
    const other = { planned: ["cli"], reports: [report("cli", "passed", { "cli-1": "passed" })] };
    expect(names(runs([apiBlocked, other]))).toEqual([]);
    expect(names(runs([apiBlocked, other, apiBlocked]))).toEqual(["api"]);
    expect(names(runs([apiBlocked, apiBlocked, other]))).toEqual(["api"]);
  });

  test("journeys the catalog blocks on purpose are not listed", () => {
    const parked = {
      planned: ["parked", "mixed"],
      reports: [
        report("parked", "blocked", { "parked-1": "blocked" }),
        report("mixed", "blocked", { "mixed-1": "passed", "mixed-2": "blocked" }),
      ],
    };
    expect(names(runs([parked, parked]))).toEqual([]);
    const both = {
      planned: ["mixed"],
      reports: [report("mixed", "blocked", { "mixed-1": "blocked", "mixed-2": "blocked" })],
    };
    expect(listedSuites(runs([both, both]))[0]?.journeys).toEqual(["mixed-1"]);
  });

  test("a suite blocked on purpose after it was listed leaves the list", () => {
    const listed = runs([apiBlocked, apiBlocked]);
    const next = nextVerdictState(listed, {
      catalog: catalogOf({ api: ["blocked", "blocked"], cli: ["automated"] }),
      planned: ["cli"],
      reports: [report("cli", "passed", { "cli-1": "passed" })],
      runUrl: url(3),
    });
    expect(next.suites).toEqual([]);
  });

  test("a suite without any reported case names all its journeys", () => {
    const silent = { planned: ["api"], reports: [report("api", "blocked", {}, "Not completed")] };
    const missing = { planned: ["api"], reports: [] };
    expect(listedSuites(runs([silent, silent]))[0]?.journeys).toEqual(["api-1", "api-2"]);
    expect(listedSuites(runs([silent, missing]))[0]).toMatchObject({
      journeys: ["api-1", "api-2"],
      reason: "No shard reported a result for this suite",
    });
  });

  test("a suite that lost its verdict after every journey passed names those journeys", () => {
    const leftover = {
      planned: ["api"],
      reports: [
        report("api", "blocked", { "api-1": "passed", "api-2": "passed" }, "Resources left"),
      ],
    };
    expect(listedSuites(runs([leftover, leftover]))[0]).toMatchObject({
      journeys: ["api-1", "api-2"],
      reason: "Resources left",
    });
  });

  test("the reason carries what the blocked journeys said", () => {
    const step = {
      planned: ["api"],
      reports: [
        {
          suite: "api",
          outcome: "blocked",
          reason: "A journey was blocked by its environment",
          cases: [
            { id: "api-1", status: "blocked", actual: "Docker is missing" },
            { id: "api-2", status: "blocked", actual: "Docker is missing" },
          ],
        },
      ],
    };
    expect(runs([step]).suites[0]?.reason).toBe(
      "A journey was blocked by its environment: Docker is missing",
    );
  });

  test("the issue text can be published whatever a suite reported", () => {
    const secret = `ghp_${"a".repeat(24)}`;
    const reason = `@someone <img src=x> \`code\`\n/home/runner/x https://evil.example ${secret}`;
    const step = {
      planned: ["api"],
      reports: [report("api", "blocked", { "api-1": "blocked" }, reason)],
    };
    const body = lostVerdictBody(runs([step, step]));
    expect(body).toEndWith(LOST_VERDICT_MARKER);
    expect(publicProblem(body.replace(LOST_VERDICT_MARKER, ""))).toBeNull();
    expect(body).not.toContain(secret);
    expect(body).toMatch(/\*\*Reason:\*\* `@someone [^`\n]*`\n/);
  });

  test("the issue text stays below GitHub's limit and says how many suites it leaves out", () => {
    const suites = Array.from({ length: 400 }, (_, index) => `suite-${index}`);
    const step = {
      planned: suites,
      reports: suites.map((suite) =>
        report(suite, "blocked", { [`${suite}-1`]: "blocked" }, "x".repeat(900)),
      ),
    };
    const using = catalogOf(Object.fromEntries(suites.map((suite) => [suite, ["automated"]])));
    const body = lostVerdictBody(runs([step, step], using));
    const shown = body.split("\n### ").length - 1;
    expect(body.length).toBeLessThan(65_536);
    expect(body).toContain("400 journey suites");
    expect(body).toContain(`${400 - shown} more suites do not fit here`);
  });

  test("an unreadable state is an error, not an empty one", () => {
    expect(() => parseVerdictState(null)).toThrow("not readable");
    expect(() => parseVerdictState({ schema: "other", suites: [] })).toThrow("not readable");
  });
});
