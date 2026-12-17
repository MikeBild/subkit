import assert from 'node:assert/strict';
import test from 'node:test';
import {checkForecast, forecastDeals, verifyVisibleOutput} from './forecast.mjs';

for (const result of ['executed','blocked']) {
  test('configured mapping runs separately when original is '+result, async () => {
    const row = {};
    const calls = [];
    const configured = await forecastDeals(row, async (_, slug, input, options) => {
      assert.equal(slug, 'list-deals');
      assert.deepEqual(input, {});
      calls.push(options?.slot);
      if (!options) return {result};
      const draft = {steps:[{query:{properties:'amount,dealstage'}},{}]};
      options.edit(draft);
      assert.equal(draft.steps[0].query.properties,'amount,dealstage,pipeline,hubspot_owner_id');
      assert.match(draft.steps[1].expression,/owner: properties\.hubspot_owner_id/);
      return {result:'execution-failed'};
    });
    assert.deepEqual(calls, [undefined,'edited-transform-and-owner-projection']);
    assert.equal(row.originalResult,result);
    assert.equal(configured.result,'execution-failed');
  });
}

test('match all three independently, including owner identity when names coincide', () => {
  const owners = ['a','b'].map(id=>({id,firstName:'Sam'}));
  const stages = [{id:'s',label:'Forecast'}];
  const deals = ['1','2','3'].map(id=>({id,properties:{pipeline:'p',amount:id,dealstage:'s',hubspot_owner_id:'a'}}));
  const rows = deals.map(({id})=>({id,amount:id,pipeline:'p',stage:'s',owner:'a'}));
  const check = items => checkForecast(items,stages,owners,{deals,owners,pipelines:[{id:'p',stages}]});
  assert.equal(check(rows).length,3);
  assert.throws(()=>check(rows.slice(1)));
  for(const delta of [{owner:'b'},{stage:'x'},{amount:'0'},{pipeline:'x'}])
    assert.throws(()=>check([{...rows[0],...delta},...rows.slice(1)]));
});

test('require visible configured output from the exact cockpit run', () => {
  const target = new URL('https://example.test/cockpit/runs/configured');
  const rows = ['1','2','3'].map(id=>({id,owner:'a'}));
  const text = JSON.stringify(rows);
  assert.equal(verifyVisibleOutput(target.href,target,text,rows),3);
  for (const bad of ['', '[]', text.replace('"a"','"b"')])
    assert.throws(()=>verifyVisibleOutput(target.href,target,bad,rows));
  for (const bad of ['original','other'])
    assert.throws(()=>verifyVisibleOutput(target.href.replace('configured',bad),target,text,rows));
});
