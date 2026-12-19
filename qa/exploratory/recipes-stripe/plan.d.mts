type Step = {
  kind: string;
  id: string;
  connector_id?: string | undefined;
  path?: string | undefined;
};
type Definition = { steps: Step[] };
type Attempt = { id: string; status: string; customer_ids: string[]; [key: string]: unknown };
type ProviderCall = { status?: number; form?: { email?: string }; idempotency_key?: string | null };
type Customer = { id: string; email?: string; [key: string]: unknown };

export const PLACEHOLDER_CONNECTOR: string;
export const OPERATION_KEY: string;
export const DISTINCT_OPERATION_KEY: string;
export function stepOfKind<T extends { steps: Step[] }>(
  definition: T,
  kind: string,
): T["steps"][number];
export function requestPath(step: Step, allowedConnectors: string[]): string;
export function installRecipe<W extends Definition>(
  recipe: { required_connectors?: { placeholder: string }[] | undefined; workflow: W },
  connectorId: string,
): W;
export function customerRetryInvocations(
  email: string,
): { key: string; input: { email: string; idempotency_key: string } }[];
export function assessCustomerRetry(run: {
  email: string;
  attempts: Attempt[];
  providerCalls: ProviderCall[];
  customersBeforeDistinct: Customer[];
  customers: Customer[];
}): {
  checks: { caller_replay: boolean; customer_reuse: boolean; distinct_operation: boolean };
  failures: string[];
};
export function assessUnboundRefusal(entry: {
  review?: { issues?: { code: string }[]; eligible?: boolean };
  result?: string;
  diagnostic?: { stage?: string; code?: string } | undefined;
  attempts?: unknown[];
  provider_calls?: unknown[];
}): string[];
