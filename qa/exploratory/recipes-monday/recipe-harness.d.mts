type Step = {
  kind: string;
  id: string;
  protocol?: string;
  url?: string;
  path?: string;
  connector_id?: string;
  graphql?: { query: string; variables?: Record<string, unknown> };
};
type Definition = { steps: Step[] };
type Call = { id: string; name: string; args: Record<string, unknown> };
type Row = { id: string; status: string; stopped_at?: string; error?: string };

export const PLACEHOLDER_CONNECTOR: string;
export function installRecipe<W extends Definition>(
  recipe: {
    required_connectors?: { placeholder: string; template: string }[] | undefined;
    workflow: W;
  },
  template: string,
  connectorId: string,
): W;
export function withFixedVariables<W extends Definition>(
  definition: W,
  input: Record<string, unknown>,
): W;
export function nextModelCall(
  body: {
    messages: {
      role: string;
      content?: unknown;
      tool_calls?: { function: { name: string } }[];
    }[];
    tools?: { function: { name: string } }[] | undefined;
  },
  invocation:
    | { marker: string; tool: string; args: Record<string, unknown>; requested: string[] }
    | undefined,
): Call | null;
export function unboundRefusalFailures(observed: {
  issues?: { code: string }[] | undefined;
  start?: { http: number; code?: string } | undefined;
  providerCalls: number;
}): string[];
export function verdictFor(error: unknown, stage: string | undefined): "failed" | "inconclusive";
export function errorText(error: Error): string;
export function explainUnreached(rows: Row[], stop: { stage?: string; error?: string }): void;
