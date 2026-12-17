// Pure planning and verdict helpers for the Stripe recipe journey (#542, #1512).
// The released recipes declare a connector placeholder; installing a recipe binds every request
// step to a saved connector, as the CLI (`--bind`) and the assistant tool `start_workflow_from_recipe`
// do. Customer retries are keyed by the caller's explicit `input.idempotency_key` (#542), never by email.

export const PLACEHOLDER_CONNECTOR = '00000000-0000-0000-0000-000000000000';
export const OPERATION_KEY = 'customer-1001';
export const DISTINCT_OPERATION_KEY = 'customer-1002';
const LEGACY_URL_PREFIX = '${connector.stripe.base_url}';

export function stepOfKind(definition, kind) {
  const found = definition.steps.filter(step => step.kind === kind);
  if (found.length !== 1) throw new Error(`expected exactly one ${kind} step, found ${found.length}`);
  return found[0];
}

// Releases before MikeBild/subkit#855 serve `url: ${connector.stripe.base_url}/...`;
// later ones serve `connector_id` (placeholder or bound id) plus `path`.
export function requestPath(step, allowedConnectors) {
  if (step.url !== undefined) {
    if (!step.url.startsWith(LEGACY_URL_PREFIX + '/')) throw new Error(`unexpected request url on step ${step.id}`);
    return step.url.slice(LEGACY_URL_PREFIX.length);
  }
  if (typeof step.connector_id !== 'string' || !allowedConnectors.includes(step.connector_id))
    throw new Error(`step ${step.id} uses an undeclared connector ${step.connector_id}`);
  if (!step.path?.startsWith('/')) throw new Error(`step ${step.id} has no relative path`);
  return step.path;
}

export function installRecipe(recipe, connectorId) {
  const declared = (recipe.required_connectors ?? []).map(item => item.placeholder);
  const placeholders = declared.length ? declared : [PLACEHOLDER_CONNECTOR];
  const definition = structuredClone(recipe.workflow);
  for (const step of definition.steps) {
    if (step.kind !== 'request') continue;
    const path = requestPath(step, placeholders);
    if (step.url !== undefined) {
      delete step.url;
      step.path = path;
    }
    step.connector_id = connectorId;
  }
  return definition;
}

export function customerRetryInvocations(email) {
  const operation = { email, idempotency_key: OPERATION_KEY };
  return [
    { key: 'same-caller-key', input: operation },
    { key: 'same-caller-key', input: operation },
    { key: 'separate-invocation', input: operation },
    { key: 'distinct-operation', input: { email, idempotency_key: DISTINCT_OPERATION_KEY } },
  ];
}

const sameIds = (ids, id) => ids.length === 1 && ids[0] === id;

export function assessCustomerRetry({ email, attempts, providerCalls, customersBeforeDistinct, customers }) {
  const [first, replay, separate, distinct] = attempts;
  const succeeded = run => run?.status === 'succeeded';
  const operationCalls = providerCalls.filter(call => call.idempotency_key === OPERATION_KEY);
  const distinctCalls = providerCalls.filter(call => call.idempotency_key === DISTINCT_OPERATION_KEY);
  const wellFormed = call => call.status === 200 && call.form?.email === email;
  const reusedId = first?.customer_ids?.length === 1 ? first.customer_ids[0] : null;
  const existing = new Set(customersBeforeDistinct.map(customer => customer.id));

  const checks = {
    caller_replay: Boolean(reusedId) && succeeded(first) && succeeded(replay) && first.id === replay.id &&
      sameIds(first.customer_ids, reusedId) && sameIds(replay.customer_ids, reusedId),
    customer_reuse: Boolean(reusedId) && customersBeforeDistinct.length === 1 && existing.has(reusedId) && succeeded(separate) &&
      separate.id !== first?.id && sameIds(separate.customer_ids, reusedId) &&
      operationCalls.length === 2 && operationCalls.every(wellFormed),
    distinct_operation: Boolean(reusedId) && succeeded(distinct) && distinct.id !== first?.id && distinct.id !== separate?.id &&
      distinct.customer_ids.length === 1 && !existing.has(distinct.customer_ids[0]) &&
      customers.filter(customer => customer.email === email).length === 2 &&
      distinctCalls.length === 1 && distinctCalls.every(wellFormed),
  };
  const failures = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
  return { checks, failures };
}

export function assessUnboundRefusal(entry) {
  const failures = [];
  if (!entry.review?.issues?.some(issue => issue.code === 'missing_binding')) failures.push('review_did_not_report_missing_binding');
  if (entry.review?.eligible !== false) failures.push('unbound_version_eligible');
  if (entry.result !== 'blocked' || entry.diagnostic?.stage !== 'approve' || entry.diagnostic?.code !== 'authority_effect_unbound')
    failures.push('unbound_write_not_refused_at_approval');
  if (entry.attempts?.length || entry.provider_calls?.length) failures.push('unbound_write_reached_provider');
  return failures;
}
