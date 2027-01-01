import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { stripVTControlCharacters } from "node:util";
import { runCommand } from "citty";
import type { AttentionItem, DigestAttention } from "../engine-client.ts";
import {
  attention,
  attentionItem,
  attentionSources,
} from "../tests/_helpers/operator-digest-fixtures.ts";
import { reviewCommand } from "./review.ts";

const ENGINE = "http://engine.test/base";
const ENV = {
  SUBKIT_PROFILE: undefined,
  SUBKIT_ENGINE_URL: ENGINE,
  SUBKIT_API_KEY: "fixture",
  SUBKIT_TENANT: "tenant",
} as const;

interface Answer {
  status: number;
  body: unknown;
}

const ok = (body: unknown): Answer => ({ status: 200, body });
const rows = (...items: unknown[]): Answer => ok({ items, total: items.length });
const refused = (status: number, code: string): Answer => ({
  status,
  body: { error: { code, message: `refused: ${code}` } },
});

interface Engine {
  attention?: Partial<DigestAttention> | Answer;
  patches?: Answer;
  skills?: Answer;
  executions?: Answer;
}

const isAnswer = (value: object): value is Answer => "status" in value && "body" in value;

function answerFor(engine: Engine, path: string): Answer {
  const source = engine.attention ?? {};
  switch (path) {
    case "/base/v1/attention":
      return isAnswer(source) ? source : ok(attention(source));
    case "/base/v1/patch-candidates":
      return engine.patches ?? rows();
    case "/base/v1/skill-candidates":
      return engine.skills ?? rows();
    case "/base/v1/executions":
      return engine.executions ?? rows();
    default:
      return refused(404, "not_found");
  }
}

let savedEnv: Record<string, string | undefined>;
let savedFetch: typeof globalThis.fetch;
let savedExitCode: typeof process.exitCode;

beforeEach(() => {
  savedEnv = Object.fromEntries(Object.keys(ENV).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedFetch = globalThis.fetch;
  savedExitCode = process.exitCode ?? 0;
});

afterEach(() => {
  globalThis.fetch = savedFetch;
  process.exitCode = savedExitCode;
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function review(engine: Engine, ...rawArgs: string[]) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const { status, body } = answerFor(engine, url.pathname);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof globalThis.fetch;
  let stdout = "";
  let stderr = "";
  const out = spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const err = spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  process.exitCode = 0;
  try {
    await runCommand(reviewCommand, { rawArgs });
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
  return {
    stdout: stripVTControlCharacters(stdout),
    stderr: stripVTControlCharacters(stderr),
    exitCode: process.exitCode,
  };
}

const ALL_CLEAR = "Nothing needs your attention.";

const action = (verb: AttentionItem["actions"][number]["verb"], href: string) => ({
  verb,
  href,
  primary: true,
  permission: "workflow:write",
});

const pausedSchedule = attentionItem({
  id: "workflow:wf-1",
  class: "stopped",
  kind: "workflow",
  subject: { kind: "workflow", id: "wf-1", name: "Invoice sync" },
  reason: "schedule_auto_paused",
  since: "2026-06-22T07:00:00Z",
  actions: [action("open", "/cockpit/workflows/wf-1#workflow-automation")],
});
const signIn = attentionItem({
  id: "connector:c1",
  subject: { kind: "connector", id: "c1", name: "CRM" },
  reason: "needs_reauth",
  actions: [action("reauth", "/cockpit/connectors/c1")],
});
const skillProposals = attentionItem({
  id: "skills",
  class: "decide",
  kind: "skill_candidates",
  reason: "skills_proposed",
  counts: { skills: 1 },
  actions: [action("review", "/cockpit/inbox?item=skills")],
});
const patchProposal = attentionItem({
  id: "workflow:wf-2",
  class: "decide",
  kind: "workflow",
  subject: { kind: "workflow", id: "wf-2", name: "Report" },
  reason: "patch_proposed",
  counts: { patches: 1 },
  actions: [action("review", "/cockpit/inbox?item=workflow%3Awf-2")],
});
const patchRow = { id: "patch-1", workflow_id: "wf-2", status: "proposed" };
const skillRow = { id: "skill-1", title: "Retry on 429", status: "proposed" };

const snooze = (item: AttentionItem): DigestAttention["snoozed"][number] => ({
  ...item,
  attention_key: `${item.id}|${item.class}|${item.reason}`,
  snoozed_until: "2026-06-23T08:00:00Z",
});

describe("bug #1783: subkit review reports the same open items as the Inbox", () => {
  test("a paused schedule and a connector that needs a sign-in are listed with their Cockpit link", async () => {
    const result = await review({ attention: { items: [pausedSchedule, signIn] } });
    expect(result.stdout).not.toContain(ALL_CLEAR);
    expect(result.stdout).toContain("2 items");
    expect(result.stdout).toContain("workflow Invoice sync: schedule auto paused");
    expect(result.stdout).toContain(`open: ${ENGINE}/cockpit/workflows/wf-1#workflow-automation`);
    expect(result.stdout).toContain("connector CRM: needs reauth");
    expect(result.stdout).toContain(`reauth: ${ENGINE}/cockpit/connectors/c1`);
    expect(result.exitCode).toBe(0);
  });

  test("an item without an action points at the Inbox", async () => {
    const result = await review({ attention: { items: [attentionItem({ id: "risk:x" })] } });
    expect(result.stdout).toContain(`open: ${ENGINE}/cockpit/inbox`);
  });

  test("--limit never hides an open Inbox item", async () => {
    const result = await review({ attention: { items: [pausedSchedule, signIn] } }, "--limit", "1");
    expect(result.stdout).toContain("Invoice sync");
    expect(result.stdout).toContain("CRM");
  });

  test("the all-clear is printed when every source answered and nothing is open", async () => {
    const result = await review({
      attention: { sources: attentionSources({ budget: "not_permitted" }) },
    });
    expect(result.stdout).toContain(ALL_CLEAR);
    expect(result.exitCode).toBe(0);
  });
});

describe("a source that cannot be read", () => {
  test("is named when the engine could not read it, without an all-clear", async () => {
    const result = await review({
      attention: { sources: attentionSources({ connectors: "failed" }) },
    });
    expect(result.stdout).not.toContain(ALL_CLEAR);
    expect(result.stderr).toContain("could not read: connectors");
    expect(result.exitCode).toBe(1);
  });

  test.each([
    ["attention", { attention: refused(500, "internal") }],
    ["patch-candidates", { patches: refused(500, "internal") }],
    ["skill-candidates", { skills: refused(500, "internal") }],
    ["executions", { executions: refused(500, "internal") }],
  ] satisfies [string, Engine][])("%s is named when its request fails", async (label, engine) => {
    const result = await review(engine);
    expect(result.stdout).not.toContain(ALL_CLEAR);
    expect(result.stderr).toContain(`could not read: ${label}`);
    expect(result.exitCode).toBe(1);
  });

  test("does not hide the open items that could be read", async () => {
    const result = await review({
      attention: { items: [signIn], sources: attentionSources({ schedules: "failed" }) },
    });
    expect(result.stdout).toContain("connector CRM: needs reauth");
    expect(result.stderr).toContain("could not read: schedules");
    expect(result.exitCode).toBe(1);
  });

  test("is in the JSON notes and sets the exit code there too", async () => {
    const result = await review(
      { attention: { sources: attentionSources({ connectors: "failed" }) } },
      "--json",
    );
    expect(JSON.parse(result.stdout)).toMatchObject({
      total: 0,
      notes: ["connectors: could not be read"],
    });
    expect(result.exitCode).toBe(1);
  });

  test("a list the caller may not read is noted and does not block the all-clear", async () => {
    const result = await review({
      skills: refused(403, "forbidden"),
      attention: { sources: attentionSources({ skills: "not_permitted" }) },
    });
    expect(result.stdout).toContain(ALL_CLEAR);
    expect(result.stderr).toContain("skill-candidates: refused: forbidden");
    expect(result.exitCode).toBe(0);
  });
});

describe("proposals the candidate lists already show", () => {
  const engine: Engine = {
    patches: rows(patchRow),
    skills: rows(skillRow),
    attention: { items: [patchProposal, skillProposals] },
  };

  test("keep their approve command and are counted once", async () => {
    const result = await review(engine);
    expect(result.stdout).toContain("2 items");
    expect(result.stdout).toContain("approve: subkit patch-candidates approve patch-1");
    expect(result.stdout).toContain("approve: subkit skill-candidates approve skill-1");
  });

  test("stay listed as an Inbox item when --limit cut the list", async () => {
    const result = await review({
      skills: rows(skillRow),
      attention: { items: [{ ...skillProposals, counts: { skills: 3 } }] },
    });
    expect(result.stdout).toContain("(3 skill proposals)");
  });

  test("a failing workflow with an open fix stays listed next to the fix", async () => {
    const failing = { ...patchProposal, class: "failing", reason: "failing" } as const;
    const result = await review({ patches: rows(patchRow), attention: { items: [failing] } });
    expect(result.stdout).toContain("2 items");
    expect(result.stdout).toContain("workflow Report: failing");
  });
});

describe("snoozed items", () => {
  test("do not count as open", async () => {
    const result = await review({ attention: { snoozed: [snooze(pausedSchedule)] } });
    expect(result.stdout).toContain(ALL_CLEAR);
    expect(result.exitCode).toBe(0);
  });

  test("take the proposals and failed runs they stand for with them", async () => {
    const failing = { ...pausedSchedule, reason: "failing", counts: { failures: 1 } } as const;
    const result = await review({
      patches: rows(patchRow),
      skills: rows(skillRow),
      executions: rows({ id: "run-1", workflow_id: "wf-1", status: "failed" }),
      attention: { snoozed: [snooze(patchProposal), snooze(skillProposals), snooze(failing)] },
    });
    expect(result.stdout).toContain(ALL_CLEAR);
  });

  test("leave the failed runs of other workflows listed", async () => {
    const result = await review({
      executions: rows({ id: "run-1", workflow_id: "wf-9", status: "failed" }),
      attention: { snoozed: [snooze(pausedSchedule)] },
    });
    expect(result.stdout).toContain("inspect: subkit executions get run-1");
  });
});

test("--json keeps its fields and adds the open Inbox items", async () => {
  const result = await review(
    {
      patches: rows(patchRow),
      skills: rows(skillRow),
      executions: rows({ id: "run-1", workflow_id: "wf-9", status: "failed" }),
      attention: { items: [signIn] },
    },
    "--json",
  );
  const printed = JSON.parse(result.stdout);
  expect(Object.keys(printed)).toEqual([
    "patch_candidates",
    "skill_candidates",
    "failed_executions",
    "attention",
    "total",
  ]);
  expect(printed.total).toBe(4);
  expect(printed.patch_candidates[0].action).toBe("subkit patch-candidates approve patch-1");
  expect(printed.attention).toEqual([
    {
      ...signIn,
      summary: "[failing] connector CRM: needs reauth",
      action: `${ENGINE}/cockpit/connectors/c1`,
    },
  ]);
  expect(result.exitCode).toBe(0);
});
