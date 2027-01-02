import assert from 'node:assert/strict';

export const PLACEHOLDER_CONNECTOR = '00000000-0000-0000-0000-000000000000';
const SEARCH_TOOL = 'search_available_tools';
const DECISIVE_STAGES = new Set(['effects', 'run', 'readback']);

export function installRecipe(recipe, template, connectorId) {
  assert.match(connectorId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  assert.notEqual(connectorId, PLACEHOLDER_CONNECTOR);
  assert.deepEqual(
    (recipe.required_connectors ?? []).map(({ template, placeholder }) => ({ template, placeholder })),
    [{ template, placeholder: PLACEHOLDER_CONNECTOR }], 'recipe must declare exactly its own connector');
  const definition = structuredClone(recipe.workflow);
  const requests = definition.steps.filter(step => step.kind === 'request');
  assert.ok(requests.length, 'recipe has no request step');
  for (const step of requests) {
    assert.equal(step.url, undefined, 'recipe step ' + step.id + ' still addresses a url');
    assert.equal(step.connector_id, PLACEHOLDER_CONNECTOR, 'recipe step ' + step.id + ' uses an undeclared connector');
    if (step.protocol === 'graphql') assert.equal(typeof step.graphql?.query, 'string');
    else assert.match(step.path ?? '', /^\/(?![\/\\])/, 'recipe step ' + step.id + ' has no relative path');
    step.connector_id = connectorId;
  }
  return definition;
}

export function withFixedVariables(definition, input) {
  const fixed = structuredClone(definition);
  for (const step of fixed.steps) {
    if (!step.graphql?.variables) continue;
    step.graphql.variables = Object.fromEntries(Object.entries(step.graphql.variables).map(([name, value]) => {
      const field = /^\$\{input\.([^}]+)\}$/.exec(value)?.[1];
      assert.ok(field && Object.hasOwn(input, field), 'no input for variable ' + name);
      return [name, input[field]];
    }));
  }
  return fixed;
}

export function nextModelCall(body, invocation) {
  const offered = (body.tools ?? []).map(tool => tool.function.name);
  const user = JSON.stringify(body.messages.findLast(message => message.role === 'user')?.content ?? '');
  if (!invocation || !user.includes(invocation.marker)) return null;
  const called = new Set([...invocation.requested, ...body.messages.flatMap(message =>
    (message.tool_calls ?? []).map(call => call.function.name))]);
  if (called.has(invocation.tool)) return null;
  if (offered.includes(invocation.tool))
    return { id: 'call_' + invocation.marker, name: invocation.tool, args: invocation.args };
  if (offered.includes(SEARCH_TOOL) && !called.has(SEARCH_TOOL))
    return { id: 'search_' + invocation.marker, name: SEARCH_TOOL, args: { query: invocation.tool } };
  return null;
}

export function unboundRefusalFailures({ issues, start, providerCalls }) {
  const failures = [];
  if (!issues?.some(issue => issue.code === 'missing_binding')) failures.push('review_did_not_report_missing_binding');
  if (start?.http !== 409 || start.code !== 'prepared_credential_unavailable') failures.push('unbound_run_not_refused');
  if (providerCalls !== 0) failures.push('unbound_run_reached_provider');
  return failures;
}

// A wrong answer after an accepted review is a product result. Everything earlier, and every
// error that is not an assertion, says nothing about the product.
export function verdictFor(error, stage) {
  return error instanceof assert.AssertionError && DECISIVE_STAGES.has(stage) ? 'failed' : 'inconclusive';
}

export function errorText(error) {
  return String(error.message).replace(/\s+/g, ' ').trim().slice(0, 400);
}

export function explainUnreached(rows, { stage, error }) {
  for (const row of rows) {
    if (row.status !== 'pending') continue;
    Object.assign(row, { status: 'inconclusive', stopped_at: stage ?? 'unknown',
      error: 'Not reached: ' + (error ?? 'the journey stopped early') });
  }
}
