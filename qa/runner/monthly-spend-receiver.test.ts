import { expect, test } from "bun:test";
import { hasPlaceholders } from "../../apps/engine/src/workflows/core/placeholder-parser.ts";
import {
  controlWorkflowSteps,
  createLedger,
  inputSchema,
  modelWorkflowSteps,
  receive,
  runInput,
} from "../exploratory/monthly-spend/receiver.mjs";

type Step = {
  id: string;
  kind: string;
  method?: string;
  path?: string;
  headers?: Record<string, string>;
};

const modelStep = {
  id: "ask",
  kind: "model" as const,
  depends_on: ["prepare"],
  prompt: "Return a synthetic summary",
};

const steps = (): Step[] => [
  ...modelWorkflowSteps({ stepConnector: "steps", modelStep }),
  ...controlWorkflowSteps({ stepConnector: "steps" }),
];

// What the scheduled endpoint-contract scan probes: committed GET request steps
// whose path has no runtime placeholder.
const scannerProbes = () =>
  steps().filter(
    (step) =>
      step.kind === "request" &&
      (step.method ?? "GET") === "GET" &&
      !hasPlaceholders(step.path ?? ""),
  );

// How a run resolves its step paths from its own input.
const resolve = (path: string, input: Record<string, unknown>) =>
  path.replace(/\$\{\s*input\.([A-Za-z_][\w-]*)\s*\}/g, (_, key) => String(input[key]));

test("bug #1530: the scheduled scan has no static GET step of the journey to probe", () => {
  expect(scannerProbes().map((step) => step.path)).toEqual([]);
});

test("bug #1530: a scan probe of a static step path counts for no run", () => {
  const ledger = createLedger();
  for (const path of ["/prepare", "/finished", "/control"]) expect(ledger.step(path)).toBeNull();
  expect(ledger.totals).toEqual({ prepare: 0, finished: 0, control: 0 });
});

test("bug #1530: each run counts its own prepare, finished and control exactly", () => {
  const ledger = createLedger();
  const first = ledger.issue("spend-first");
  const second = ledger.issue("spend-second");
  const control = ledger.issue("spend-control");
  const byId = new Map(steps().map((step) => [step.id, step.path ?? ""]));
  for (const [input, id] of [
    [first, "prepare"],
    [first, "finished"],
    [second, "prepare"],
    [control, "control"],
  ] as const)
    expect(ledger.step(resolve(byId.get(id)!, input))).toMatchObject({ name: id, ordinal: 1 });
  expect(ledger.step(resolve(byId.get("finished")!, second))).toMatchObject({
    name: "finished",
    run: "spend-second",
    ordinal: 1,
  });
  expect(ledger.run("spend-first")).toEqual({ prepare: 1, finished: 1, control: 0 });
  expect(ledger.run("spend-second")).toEqual({ prepare: 1, finished: 1, control: 0 });
  expect(ledger.run("spend-control")).toEqual({ prepare: 0, finished: 0, control: 1 });
  expect(ledger.totals).toEqual({ prepare: 2, finished: 2, control: 1 });
});

test("bug #1530: a well-formed tag the journey never issued counts for no run", () => {
  const ledger = createLedger();
  ledger.issue("spend-first");
  for (const name of ["prepare", "finished", "control"]) {
    expect(ledger.issued("unknown-run")).toBe(false);
    expect(ledger.step(`/${name}/unknown-run`)).toBeNull();
  }
  expect(ledger.totals).toEqual({ prepare: 0, finished: 0, control: 0 });
  expect(ledger.run("unknown-run")).toEqual({ prepare: 0, finished: 0, control: 0 });
  expect(ledger.issued("spend-first")).toBe(true);
  expect(ledger.step("/prepare/spend-first")).toMatchObject({ name: "prepare", ordinal: 1 });
  expect(ledger.totals).toEqual({ prepare: 1, finished: 0, control: 0 });
});

test("bug #1530: the receiver rejects marked GETs for an unissued tag before counting", () => {
  const ledger = createLedger();
  ledger.issue("spend-first");
  for (const name of ["prepare", "finished", "control"] as const)
    expect(receive(ledger, { method: "GET", url: `/${name}/unknown-run`, marker: name })).toEqual({
      kind: "unissued",
      name,
    });
  for (const name of ["prepare", "finished", "control"])
    expect(receive(ledger, { method: "GET", url: `/${name}`, marker: name })).toEqual({
      kind: "ignored",
    });
  expect(
    receive(ledger, { method: "POST", url: "/prepare/spend-first", marker: "prepare" }),
  ).toEqual({
    kind: "ignored",
  });
  expect(
    receive(ledger, { method: "GET", url: "/prepare/spend-first", marker: undefined }),
  ).toEqual({
    kind: "unmarked",
    name: "prepare",
    run: "spend-first",
    absent: true,
  });
  expect(ledger.totals).toEqual({ prepare: 0, finished: 0, control: 0 });
  expect(
    receive(ledger, { method: "GET", url: "/prepare/spend-first", marker: "prepare" }),
  ).toEqual({
    kind: "step",
    step: { name: "prepare", run: "spend-first", ordinal: 1 },
  });
  expect(ledger.totals).toEqual({ prepare: 1, finished: 0, control: 0 });
});

test("bug #1530: issuing a run tag validates it and keeps earlier counts", () => {
  const ledger = createLedger();
  expect(() => ledger.issue("Bad/run")).toThrow();
  expect(ledger.issue("spend-first")).toEqual({ run: "spend-first" });
  ledger.step("/finished/spend-first");
  expect(ledger.issue("spend-first")).toEqual({ run: "spend-first" });
  expect(ledger.run("spend-first")).toEqual({ prepare: 0, finished: 1, control: 0 });
});

test("bug #1530: the run input satisfies the workflow input schema", () => {
  expect(inputSchema).toMatchObject({ type: "object", required: ["run"] });
  const input = runInput("spend-first");
  expect(input).toEqual({ run: "spend-first" });
  expect(input.run.length).toBeLessThanOrEqual(inputSchema.properties.run.maxLength);
  expect(() => runInput("Bad/run")).toThrow();
  expect(createLedger().step("/prepare/Bad%2Frun")).toBeNull();
});

test("bug #1530: the model step stays between prepare and finished without runtime values", () => {
  const [prepare, ask, finished] = steps();
  expect([prepare?.id, ask, finished?.id]).toEqual(["prepare", modelStep, "finished"]);
  expect(finished).toMatchObject({ depends_on: ["ask"] });
  expect(hasPlaceholders(JSON.stringify(ask))).toBe(false);
});

test("bug #1530: every counted step names itself in the step header", () => {
  for (const step of steps().filter((item) => item.kind === "request"))
    expect(step.headers).toEqual({ "x-qa-monthly-step": step.id });
});
