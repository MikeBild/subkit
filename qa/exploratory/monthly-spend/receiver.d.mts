export type StepName = "prepare" | "finished" | "control";
export type StepCounts = { prepare: number; finished: number; control: number };
export type RequestStep = {
  id: string;
  kind: "request";
  method: string;
  connector_id: string;
  path: string;
  headers: Record<string, string>;
  depends_on?: string[];
};
export type ModelStep = { id: string; kind: "model"; depends_on?: string[]; prompt: string };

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
  stepConnector: string;
  modelStep: ModelStep;
}): (RequestStep | ModelStep)[];
export function controlWorkflowSteps(options: { stepConnector: string }): RequestStep[];
export function parseStep(url: string | undefined): { name: StepName; run: string } | null;
export function createLedger(): {
  totals: StepCounts;
  issue(run: string): { run: string };
  issued(run: string): boolean;
  step(url: string | undefined): { name: StepName; run: string; ordinal: number } | null;
  run(run: string): StepCounts;
};
export type Received =
  | { kind: "ignored" }
  | { kind: "unissued"; name: StepName }
  | { kind: "unmarked"; name: StepName; run: string; absent: boolean }
  | { kind: "step"; step: { name: StepName; run: string; ordinal: number } };
export function receive(
  ledger: ReturnType<typeof createLedger>,
  request: {
    method: string | undefined;
    url: string | undefined;
    marker: string | string[] | undefined;
  },
): Received;
