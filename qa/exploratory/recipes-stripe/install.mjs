import assert from 'node:assert/strict';

const placeholder='00000000-0000-0000-0000-000000000000';
const legacyPrefix='${connector.stripe.base_url}';

export function installedWorkflow(recipe,id){
  assert.match(id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  assert.notEqual(id,placeholder);
  const definition=structuredClone(recipe.workflow);
  const required=recipe.required_connectors??[];
  if(required.length){
    assert.equal(required.length,1);
    assert.equal(required[0].template,'stripe');
    assert.equal(required[0].placeholder,placeholder);
  }
  const requests=definition.steps.filter(step=>step.kind==='request');
  assert.ok(requests.length);
  for(const step of requests){
    if(step.url!==undefined){
      assert.equal(required.length,0);
      assert.equal(step.connector_id,undefined);
      assert.ok(step.url.startsWith(legacyPrefix+'/'));
      continue;
    }
    assert.match(step.path,/^\/(?![\/\\])/);
    if(step.connector_id===placeholder){
      assert.equal(required.length,1);
      step.connector_id=id;
    }
    assert.equal(step.connector_id,id);
  }
  return definition;
}

export function customerInput(workflow,email){
  const step=workflow.steps.find(item=>item.kind==='request');
  assert.equal(step.headers?.['Idempotency-Key'],'${input.idempotency_key}');
  return {email,idempotency_key:'customer-1001'};
}
