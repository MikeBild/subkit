import { expect, test } from "bun:test";
import { hasPlaceholders } from "../../apps/engine/src/workflows/core/placeholder-parser.ts";
import {
  controlWorkflowSteps,
  createLedger,
  inputSchema,
  modelWorkflowSteps,
  runInput,
} from "../exploratory/monthly-spend/receiver.mjs";

type Step = { id: string; method?: string; path: string };

const steps = (): Step[] => [
  ...modelWorkflowSteps({ modelConnector: "model", stepConnector: "steps", model: "gpt-4.1-mini" }),
  ...controlWorkflowSteps({ stepConnector: "steps" }),
];

// What the scheduled endpoint-contract scan probes: committed GET request steps
// whose path has no runtime placeholder.
const scannerProbes = () =>
  steps().filter((step) => (step.method ?? "GET") === "GET" && !hasPlaceholders(step.path));

// How a run resolves its step paths from its own input.
const resolve = (path: string, input: Record<string, unknown>) =>
  path.replace(/\$\{\s*input\.([A-Za-z_][\w-]*)\s*\}/g, (_, key) => String(input[key]));

test("bug #1530: the scheduled scan has no static GET step of the journey to probe", () => {
  expect(scannerProbes().map((step) => step.path)).toEqual([]);
});

test("bug #1530: a scan probe of a static step path counts for no run", () => {
  const ledger = createLedger();
  for (const path of ["/prepare", "/finished", "/control"]) expect(ledger.step(path)).toBeNull();
  expect(ledger.totals).toEqual({ model: 0, prepare: 0, finished: 0, control: 0 });
});

test("bug #1530: each run counts its own prepare, finished and control exactly", () => {
  const ledger = createLedger();
  const first = runInput("spend-first");
  const second = runInput("spend-second");
  const control = runInput("spend-control");
  const byId = new Map(steps().map((step) => [step.id, step.path]));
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
  expect(ledger.totals).toMatchObject({ prepare: 2, finished: 2, control: 1 });
});

test("bug #1530: the run input satisfies the workflow input schema", () => {
  expect(inputSchema).toMatchObject({ type: "object", required: ["run"] });
  const input = runInput("spend-first");
  expect(input).toEqual({ run: "spend-first" });
  expect(input.run.length).toBeLessThanOrEqual(inputSchema.properties.run.maxLength);
  expect(() => runInput("Bad/run")).toThrow();
  expect(createLedger().step("/prepare/Bad%2Frun")).toBeNull();
});

test("bug #1530: the model step stays a POST without runtime values", () => {
  const ask = steps().find((step) => step.id === "ask")!;
  expect(ask.method).toBe("POST");
  expect(hasPlaceholders(JSON.stringify(ask))).toBe(false);
});
