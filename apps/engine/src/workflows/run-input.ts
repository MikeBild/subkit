import { walkStrings } from "./core/walk-strings.ts";

function looksLikeStructuredJson(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 2) return false;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  return (first === "{" && last === "}") || (first === "[" && last === "]");
}

export function normalizeWorkflowRunInput(
  input: unknown,
  schema?: Record<string, unknown>,
): unknown {
  if (input === undefined && schema?.type === "object") return {};
  if (typeof input !== "string" || !looksLikeStructuredJson(input)) {
    return input;
  }
  try {
    return JSON.parse(input);
  } catch {
    return input;
  }
}

export function workflowInputObjectKeys(input: unknown): string[] {
  const normalized = normalizeWorkflowRunInput(input);
  if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) {
    return [];
  }
  return Object.keys(normalized);
}

export interface UnsetWriteInput {
  step_id: string;
  input: string;
}

interface StepLike {
  id?: unknown;
  kind?: unknown;
  method?: unknown;
  protocol?: unknown;
}

interface DefinitionLike {
  steps?: readonly unknown[];
  input_schema?: unknown;
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS", "LIST", "SELECT"]);
const INPUT_REF_RE = /\$\{\s*input\.([A-Za-z_][\w-]*)/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function writes(step: StepLike): boolean {
  if (step.kind === "call") return true;
  if (step.kind !== "request") return false;
  if (typeof step.method === "string") return !READ_METHODS.has(step.method.toUpperCase());
  return step.protocol === "mcp";
}

function hasDefault(schema: unknown, name: string): boolean {
  if (!isRecord(schema) || !isRecord(schema.properties)) return false;
  const property = schema.properties[name];
  return isRecord(property) && property.default !== undefined;
}

function supplied(input: unknown, name: string): boolean {
  if (!isRecord(input)) return false;
  const value = input[name];
  return value !== undefined && value !== null && value !== "";
}

export function unsetWriteInputs(definition: DefinitionLike, input: unknown): UnsetWriteInput[] {
  const found: UnsetWriteInput[] = [];
  const seen = new Set<string>();
  for (const raw of definition.steps ?? []) {
    if (!isRecord(raw)) continue;
    const step = raw as StepLike & Record<string, unknown>;
    if (typeof step.id !== "string" || !writes(step)) continue;
    const stepId = step.id;
    walkStrings(step, (text) => {
      for (const match of text.matchAll(INPUT_REF_RE)) {
        const name = match[1];
        if (!name || hasDefault(definition.input_schema, name) || supplied(input, name)) continue;
        const key = `${stepId}\u0000${name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ step_id: stepId, input: name });
      }
    });
  }
  return found;
}

export function describeUnsetWriteInputs(unset: ReadonlyArray<UnsetWriteInput>): string {
  const parts = unset.map((entry) => `step \`${entry.step_id}\` sends to input \`${entry.input}\``);
  return `The destination is not set yet: ${parts.join("; ")}. No value is supplied and the input has no default, so nothing would be delivered. Enter the real recipient first, then activate.`;
}
