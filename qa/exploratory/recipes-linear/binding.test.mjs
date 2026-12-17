import test from 'node:test';
import assert from 'node:assert/strict';
import {installedWorkflow, legacyUrl} from './binding.mjs';

const original='11111111-1111-4111-8111-111111111111';
const control='22222222-2222-4222-8222-222222222222';
const placeholder='00000000-0000-0000-0000-000000000000';
const request={kind:'request',protocol:'graphql',connector_id:placeholder,graphql:{query:'query Demo { viewer { id } }',variables:{}}};
const recipe={required_connectors:[{template:'linear',placeholder}],workflow:{steps:[request]}};

test('only the connector changes and controls cannot share the original',()=>{
  for (const edited of [true,false]) {
    const installed=installedWorkflow(recipe,original,control,edited);
    assert.deepEqual(installed.steps,[{...request,connector_id:edited?control:original}]);
    assert.equal(request.connector_id,placeholder);
  }
  assert.throws(()=>installedWorkflow(recipe,original,original,true));
  assert.throws(()=>installedWorkflow(recipe,placeholder,control,false));
});

test('reject undeclared, conflicting and already bound requests',()=>{
  for (const change of [{path:'/graphql'},{url:legacyUrl},{connector_id:control},{protocol:'http'}]) {
    assert.throws(()=>installedWorkflow({...recipe,workflow:{steps:[{...request,...change}]}},original,control,false));
  }
  for(const required of [[],[{template:'other',placeholder}],[{template:'linear',placeholder:control}]]) {
    assert.throws(()=>installedWorkflow({...recipe,required_connectors:required},original,control,false));
  }
});

test('legacy URL-only templates keep their original representation',()=>{
  const workflow={steps:[{kind:'request',url:legacyUrl}]};
  assert.deepEqual(installedWorkflow({workflow},original,control,false),workflow);
});
