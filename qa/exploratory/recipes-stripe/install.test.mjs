import assert from 'node:assert/strict';
import test from 'node:test';
import {installedWorkflow,customerInput} from './install.mjs';

const id='11111111-1111-4111-8111-111111111111';
const placeholder='00000000-0000-0000-0000-000000000000';
const required={template:'stripe',placeholder};
const request={kind:'request',connector_id:placeholder,path:'/customers',
  headers:{'Idempotency-Key':'${input.idempotency_key}'},body:'${scope.form.data}'};
const recipe={required_connectors:[required],workflow:{steps:[{kind:'transform'},request]}};

test('install changes only the declared request binding and preserves the operation key',()=>{
  const workflow=installedWorkflow(recipe,id);
  assert.deepEqual(workflow.steps,[{kind:'transform'},{...request,connector_id:id}]);
  assert.equal(request.connector_id,placeholder);
  assert.deepEqual(customerInput(workflow,'user@example.invalid'),{
    email:'user@example.invalid',idempotency_key:'customer-1001'});
  delete workflow.steps[1].headers['Idempotency-Key'];
  assert.throws(()=>customerInput(workflow,'user@example.invalid'));
});

test('reject undeclared, conflicting and unresolved bindings',()=>{
  for(const required_connectors of [[],[required,required],[{...required,template:'other'}],[{...required,placeholder:id}]]){
    assert.throws(()=>installedWorkflow({...recipe,required_connectors},id));
  }
  for(const change of [{connector_id:'other'},{url:'http://example.test'},{path:'//example.test'}]){
    assert.throws(()=>installedWorkflow({...recipe,workflow:{steps:[{...request,...change}]}},id));
  }
  for(const invalid of [placeholder,undefined,'bad'])assert.throws(()=>installedWorkflow(recipe,invalid));
});

test('already bound and legacy inputs keep their path and request representation',()=>{
  for(const step of [{...request,connector_id:id},{kind:'request',url:'${connector.stripe.base_url}/invoices'}]){
    const workflow={steps:[step]};
    assert.deepEqual(installedWorkflow({workflow},id),workflow);
  }
});
