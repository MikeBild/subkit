import assert from 'node:assert/strict';

// Single-recipe GET returns an installable template, including its connector placeholder.
export function fixtureWorkflow(recipe, connector) {
  const definition=structuredClone(recipe.workflow);
  const required=recipe.required_connectors??[];
  if (!required.length) return definition;
  assert.equal(required.length,1);
  const [{template,placeholder}]=required;
  assert.equal(template,connector.template_slug);
  assert.equal(template,connector.slug);
  assert.equal(connector.environment,'dev');
  assert.equal(new URL(connector.base_url).hostname,'127.0.0.1');
  assert.match(connector.id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  assert.equal(placeholder,'00000000-0000-0000-0000-000000000000');
  assert.notEqual(connector.id,placeholder);
  const requests=definition.steps.filter(step=>step.kind==='request');
  assert.ok(requests.length);
  for(const step of requests) {
    assert.equal(step.connector_id,placeholder);
    step.connector_id=connector.id;
    fixturePath(step,connector);
  }
  return definition;
}

export function fixturePath(step,connector) {
  let path=step.path;
  if (step.url!==undefined) {
    const prefix='${connector.'+connector.slug+'.base_url}';
    assert.ok(step.url.startsWith(prefix));
    path=step.url.slice(prefix.length);
  } else {
    assert.equal(step.connector_id,connector.id);
  }
  assert.match(path,/^\/(?![\/\\])/);
  return path;
}
