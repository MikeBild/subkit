import assert from 'node:assert/strict';

export const legacyUrl = '${connector.linear.base_url}';
const placeholder = '00000000-0000-0000-0000-000000000000';

export function installedWorkflow(recipe, fixture, control, edited) {
  const definition = structuredClone(recipe.workflow);
  const steps = definition.steps.filter(step => step.kind === 'request');
  assert.ok(steps.length);
  const required = recipe.required_connectors ?? [];
  if (!required.length) {
    for (const step of steps) {
      assert.equal(step.url, legacyUrl);
      assert.equal(step.connector_id, undefined);
    }
    return definition;
  }
  assert.equal(required.length, 1);
  assert.equal(required[0].template, 'linear');
  assert.equal(required[0].placeholder, placeholder);
  assert.notEqual(fixture, control);
  for (const id of [fixture, control]) {
    assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
    assert.notEqual(id, placeholder);
  }
  for (const step of steps) {
    assert.equal(step.protocol, 'graphql');
    assert.equal(typeof step.graphql?.query, 'string');
    assert.equal(step.connector_id, placeholder);
    assert.equal(step.url, undefined);
    assert.equal(step.path, undefined);
    step.connector_id = edited ? control : fixture;
  }
  return definition;
}
