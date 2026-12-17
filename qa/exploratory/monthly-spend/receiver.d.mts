export type StepName = "prepare" | "finished" | "control";
export type StepCounts = { prepare: number; finished: number; control: number };
export type RequestStep = {
  id: string;
  kind: "request";
  method: string;
  connector_id: string;
  path: string;
  depends_on?: string[];
  body?: unknown;
};

export const STEP_NAMES: readonly StepName[];
export function stepPath(name: StepName): string;
export const inputSchema: {
  type: "object";
  required: ["run"];
  additionalProperties: false;
  properties: { run: { type: "string"; minLength: number; maxLength: number } };
};
export function runInput(run: string): { run: string };
export function modelWorkflowSteps(options: {
  modelConnector: string;
  stepConnector: string;
  model: string;
}): RequestStep[];
export function controlWorkflowSteps(options: { stepConnector: string }): RequestStep[];
export function parseStep(url: string | undefined): { name: StepName; run: string } | null;
export function createLedger(): {
  totals: StepCounts & { model: number };
  model(): number;
  step(url: string | undefined): { name: StepName; run: string; ordinal: number } | null;
  run(run: string): StepCounts;
};
