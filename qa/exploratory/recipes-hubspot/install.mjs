import assert from 'node:assert/strict';

const placeholder = '00000000-0000-0000-0000-000000000000';
const prefix = '${connector.hubspot.base_url}';

export function installRecipe(recipe, connector, {bindLegacyContact = false} = {}) {
  assert.match(connector, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  assert.notEqual(connector, placeholder);
  const required = recipe.required_connectors ?? [];
  assert.ok(Array.isArray(required));
  if (required.length) {
    assert.equal(required.length, 1);
    assert.equal(required[0].template, 'hubspot');
    assert.equal(required[0].placeholder, placeholder);
  }
  const definition = structuredClone(recipe.workflow);
  const requests = definition.steps.filter(step => step.kind === 'request');
  assert.ok(requests.length);
  for (const step of requests) {
    if (required.length) {
      assert.equal(step.url, undefined);
      assert.equal(step.connector_id, placeholder);
    } else {
      assert.equal(step.connector_id, undefined);
      assert.equal(step.path, undefined);
      assert.ok(typeof step.url === 'string' && step.url.startsWith(prefix + '/crm/v3/'));
      if (!bindLegacyContact) continue;
      assert.ok(['create-contact', 'search-contacts-by-email'].includes(recipe.slug));
      step.path = step.url.slice(prefix.length);
      delete step.url;
    }
    assert.ok(typeof step.path === 'string' && step.path.startsWith('/crm/v3/'));
    step.connector_id = connector;
  }
  return definition;
}

export function contactRequest(definition, path) {
  const requests = definition.steps.filter(step => step.kind === 'request');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].path, '/crm/v3/objects/contacts' + path);
  return requests[0];
}
