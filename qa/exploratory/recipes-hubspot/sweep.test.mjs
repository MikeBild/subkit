import {test} from 'node:test';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {fixtureServer} from './fixture.mjs';
import {checkSweep} from './sweep.mjs';

test('deal search filters stage and date, projects fields and preserves the GET list', async t => {
  const server = fixtureServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const state = async () => (await fetch(base+'/_state')).json();
  const {deals} = await state();
  const path = '/crm/v3/objects/deals';
  const near = Date.parse(deals[0].properties.closedate);
  const post = (from, until, stage = 'closedlost', paging = {}) => fetch(base+path+'/search', {
    method:'POST', body:JSON.stringify({properties:['dealname','closedate','dealstage'], ...paging,
      filterGroups:[{filters:[{propertyName:'dealstage', operator:'EQ', value:stage},
        {propertyName:'closedate', operator:'BETWEEN', value:String(from), highValue:String(until)}]}]}),
  }).then(async response => ({status:response.status, data:await response.json()}));
  const result = await post(near, near);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.results.map(row=>row.id), ['701']);
  assert.equal(result.data.results[0].properties.amount, undefined);
  assert.deepEqual((await post(near,near,'closedwon')).data.results.map(row=>row.id), ['702']);
  assert.equal((await post(near+1,near+2)).data.total, 0);
  assert.equal((await post(near+1,near)).status, 400);
  const end = Date.parse(deals[2].properties.closedate);
  const first = (await post(near,end,'closedlost',{limit:1})).data;
  assert.equal(first.total,2);
  const last = (await post(near,end,'closedlost',{limit:1,after:first.paging.next.after})).data;
  assert.deepEqual(last.results.map(row=>row.id), ['703']);
  assert.equal(last.paging,undefined);
  assert.deepEqual((await (await fetch(base+path)).json()).results, deals);
  const after = await state();
  assert.deepEqual(after.deals,deals);
  assert.deepEqual(after.journal[0].response,result.data);
});

test('each invocation must read the same due deal and only the first can report it as new', () => {
  const due = {id:'701',properties:{dealstage:'closedlost',dealname:'Synthetic',closedate:new Date(1000).toISOString()}};
  const sweep = {sweepMode:'search', provider_calls:[], attempts:[]};
  for (let i=0;i<2;i++) {
    sweep.provider_calls.push({method:'POST',path:'/crm/v3/objects/deals/search',status:200,
      body:{filterGroups:[{filters:[{propertyName:'dealstage',operator:'EQ',value:'closedlost'},
        {propertyName:'closedate',operator:'BETWEEN',value:String(i),highValue:String(i+604800000)}]}]},
      response:{total:1, results:[due]}});
    sweep.attempts.push({id:String(i),callsThroughAttempt:i+1,status:'succeeded',output:{
      swept_at:new Date(i).toISOString(),deals_in_window:1,prior_sweep_size:i?1:null,new_since_last_sweep:1-i,
      deals:[{id:due.id,dealname:due.properties.dealname,closedate:due.properties.closedate,seen_before:i===1}],
    }});
  }
  checkSweep(sweep,[due]);
  for (const change of [{prior_sweep_size:null},{prior_sweep_size:undefined},{new_since_last_sweep:1},{deals:[]}]) {
    const bad=structuredClone(sweep);
    Object.assign(bad.attempts[1].output,change);
    assert.throws(()=>checkSweep(bad,[due]));
  }
  const duplicate = structuredClone(sweep);
  duplicate.attempts[0].callsThroughAttempt = 2;
  assert.throws(()=>checkSweep(duplicate,[due]));
  sweep.attempts[1].id=sweep.attempts[0].id;
  assert.throws(()=>checkSweep(sweep,[due]));
});

test('the installed search cannot pass on a legacy result with missing or GET-only evidence', () => {
  const deals=[{id:'701',properties:{dealstage:'closedlost'}}];
  const attempts = [0,1].map(i=>({id:String(i),status:'succeeded',callsThroughAttempt:i+1,
    output:{deals_in_window:1,prior_sweep:'previous'}}));
  for (const provider_calls of [[],[{method:'GET'},{method:'GET'}]]) {
    checkSweep({sweepMode:'legacy',attempts,provider_calls},deals);
    assert.throws(()=>checkSweep({sweepMode:'search',attempts,provider_calls},deals));
  }
});
