import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fixtureWorkflow, fixturePath} from './recipe-fixture.mjs';

const templates=JSON.parse(readFileSync(new URL('../../apps/engine/src/connectors/templates.json',import.meta.url)));
const id='11111111-1111-4111-8111-111111111111';
const fixture=slug=>({id,slug,template_slug:slug,environment:'dev',base_url:'http://127.0.0.1:8080/'});
for (const slug of ['airtable','intercom','notion','twilio']) {
  test(slug+' changes only declared request bindings and preserves the published definition',()=>{
    const recipes=templates.find(t=>t.slug===slug).recipes.filter(r=>r.required_connectors.length);
    assert.ok(recipes.length);
    for(const recipe of recipes){
      const original=structuredClone(recipe.workflow);
      const bound=fixtureWorkflow(recipe,fixture(slug));
      assert.deepEqual(recipe.workflow,original);
      const step=bound.steps.find(s=>s.kind==='request');
      assert.equal(step.connector_id,id);
      assert.equal(fixturePath(step,fixture(slug)),step.path);
      step.connector_id=recipe.required_connectors[0].placeholder;
      assert.deepEqual(bound,original);
    }
  });
}
test('invalid bindings cannot select another connector or destination',()=>{
  const recipe=templates.find(t=>t.slug==='notion').recipes[0];
  const local=fixture('notion');
  for(const change of [{environment:'prod'},{template_slug:'other'},{base_url:'https://example.test/'},{id:''}]){
    assert.throws(()=>fixtureWorkflow(recipe,{...local,...change}));
  }
  assert.throws(()=>fixtureWorkflow({...recipe,required_connectors:[...recipe.required_connectors,...recipe.required_connectors]},local));
  const other=structuredClone(recipe);
  other.workflow.steps[0].connector_id='unrelated';
  assert.throws(()=>fixtureWorkflow(other,local));
  assert.throws(()=>fixturePath({connector_id:id,path:'//example.test'},local));
  assert.throws(()=>fixturePath({connector_id:'other',path:'/read'},local));
});
test('legacy recipes remain intact and use only their own template prefix',()=>{
  const step={kind:'request',url:'${connector.notion.base_url}/search'};
  const recipe={workflow:{steps:[step]}};
  assert.deepEqual(fixtureWorkflow(recipe,fixture('notion')),recipe.workflow);
  assert.equal(fixturePath(step,fixture('notion')),'/search');
  assert.throws(()=>fixturePath(step,fixture('intercom')));
});
test('the published lookup without a connector placeholder stays unchanged',()=>{
  const recipe=templates.find(t=>t.slug==='twilio').recipes.find(r=>r.slug==='verify-phone-lookup');
  assert.deepEqual(recipe.required_connectors,[]);
  assert.deepEqual(fixtureWorkflow(recipe,fixture('twilio')),recipe.workflow);
});
