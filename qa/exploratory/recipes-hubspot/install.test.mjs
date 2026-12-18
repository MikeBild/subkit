import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {contactRequest, installRecipe} from './install.mjs';

const connector = '01234567-89ab-4cde-8abc-0123456789ab';
const placeholder = '00000000-0000-0000-0000-000000000000';
const catalog = JSON.parse(readFileSync(new URL('../../../apps/engine/src/connectors/templates.json', import.meta.url)));
const recipes = catalog.find(item => item.slug === 'hubspot').recipes;
const recipe = recipes.find(item => item.slug === 'create-contact');

test('only the declared connector changes on installation of each stock recipe', () => {
  assert.ok(recipes.length > 0);
  for (const source of recipes) {
    const original = structuredClone(source);
    const installed = installRecipe(source, connector);
    for (const step of installed.steps.filter(step => step.kind === 'request')) {
      assert.equal(step.connector_id, connector);
      step.connector_id = placeholder;
    }
    assert.deepEqual(installed, original.workflow);
    assert.deepEqual(source, original);
  }
});

test('rejects undeclared, unrelated, pre-bound and ambiguous targets', () => {
  for (const required_connectors of [[], [{template:'other', placeholder}],
    [{template:'hubspot', placeholder:connector}], [...recipe.required_connectors, ...recipe.required_connectors]])
    assert.throws(() => installRecipe({...recipe, required_connectors}, connector));
  for (const patch of [{connector_id:connector}, {url:'https://remote.example.test/'}, {path:'/other'}]) {
    const copy = structuredClone(recipe);
    Object.assign(copy.workflow.steps.find(step => step.kind === 'request'), patch);
    assert.throws(() => installRecipe(copy, connector));
  }
  assert.throws(() => installRecipe(recipe, placeholder));
  assert.throws(() => installRecipe(recipe, 'invalid'));
});

test('contact edits target only the matching POST even with a preceding transform', () => {
  for (const [slug, suffix] of [['create-contact',''], ['search-contacts-by-email','/search']]) {
    const source = recipes.find(item => item.slug === slug);
    const installed = installRecipe(source, connector, {bindLegacyContact:true});
    const request = contactRequest(installed, suffix);
    const transforms = structuredClone(installed.steps.filter(step => step.kind === 'transform'));
    request.body = {properties:{}};
    assert.deepEqual(installed.steps.filter(step => step.kind === 'transform'), transforms);
    assert.throws(() => contactRequest(installed, '/wrong'));
  }
});

test('legacy URL remains unchanged until explicit configuration', () => {
  const step = {kind:'request', method:'POST', url:'${connector.hubspot.base_url}/crm/v3/objects/contacts'};
  const source = {slug:'create-contact',workflow:{steps:[step]}};
  assert.deepEqual(installRecipe(source, connector), source.workflow);
  const installed = installRecipe(source, connector, {bindLegacyContact:true});
  assert.equal(contactRequest(installed, '').connector_id, connector);
  assert.equal(installed.steps[0].url, undefined);
  assert.ok(step.url);
});

test('legacy forecast projection does not rebind the request', () => {
  const request = {kind:'request', method:'GET', url:'${connector.hubspot.base_url}/crm/v3/objects/deals',
    query:{properties:'amount,dealstage'}};
  const source = {slug:'list-deals', workflow:{steps:[request, {kind:'transform'}]}};
  const installed = installRecipe(source, connector);
  installed.steps[0].query.properties += ',pipeline,hubspot_owner_id';
  assert.equal(installed.steps[0].url, request.url);
  assert.equal(installed.steps[0].connector_id, undefined);
  assert.throws(() => installRecipe(source, connector, {bindLegacyContact:true}));
});
