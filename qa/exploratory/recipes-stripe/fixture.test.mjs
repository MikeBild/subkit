import assert from 'node:assert/strict';
import test from 'node:test';
import {handle} from './fixture.mjs';

async function request(url,method='GET',key){
  let reply;
  await handle({method,url,headers:{'idempotency-key':key,'content-type':'application/x-www-form-urlencoded'},
    async *[Symbol.asyncIterator](){if(key)yield 'email=operator%40example.invalid';}},
    {writeHead(status){return {end(body){reply={status,...JSON.parse(body)};}};}});
  return reply;
}

test('the watermark excludes old charges and returns only the next insertion',async()=>{
  const path='/v1/charges?limit=100';
  const page=await request(path);
  assert.deepEqual(page.data.map(row=>row.id),['ch_second','ch_first']);
  const next=path+'&ending_before='+page.data[0].id;
  assert.deepEqual((await request(next)).data,[]);
  await request('/_new-charge','POST');
  try {
    assert.deepEqual((await request(next)).data.map(row=>row.id),['ch_new']);
    const prior=await request('/v1/charges?limit=1&ending_before=ch_first');
    assert.deepEqual(prior.data.map(row=>row.id),['ch_second']);
    assert.equal(prior.has_more,true);
    const both=await request("/v1/charges?limit=2&ending_before=ch_first");
    assert.deepEqual(both.data.map(row=>row.id),["ch_new","ch_second"]);
    assert.equal(both.has_more,false);
  } finally {await request('/_reset-charges','POST');}
});

test('both directions reject missing or conflicting cursors',async()=>{
  for(const query of ['ending_before=unknown','ending_before=','starting_after=unknown','starting_after=ch_second&ending_before=ch_first']){
    assert.equal((await request('/v1/charges?'+query)).status,400);
  }
});

test('forward pagination keeps the 101st transaction',async()=>{
  const page=await request('/v1/balance_transactions?limit=100&starting_after=txn_100');
  assert.deepEqual(page.data.map(row=>row.id),['txn_101']);
  assert.equal(page.has_more,false);
});

test('operation key distinguishes retries from other work for the same address',async()=>{
  const create=key=>request('/v1/customers','POST',key);
  const first=await create('customer-1001');
  assert.equal(first.status,200);
  assert.ok(first.id);
  assert.equal((await create('customer-1001')).id,first.id);
  const other=await create('customer-1002');
  assert.equal(other.status,200);
  assert.notEqual(other.id,first.id);
});
