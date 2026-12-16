import assert from 'node:assert/strict';
export async function concurrentCase({ cli, versions, read }, observed, bytes) {
  const uploaded = await cli(['files','upload','original.txt','--json']);
  assert.equal(uploaded.exit, 0);
  const { id } = JSON.parse(uploaded.stdout);
  assert.ok(id);
  observed.replacements = await Promise.all(['alpha','bravo'].map(name => cli(['files','replace',id,name+'.txt','--json'])));
  observed.versions = await versions(id);
  observed.content = await Promise.all([1,2,3].map(version => read(id,version)));
  observed.current = await read(id);
  assert.deepEqual(observed.replacements.map(r => r.exit), [0,0]);
  assert.deepEqual(observed.replacements.map(r => JSON.parse(r.stdout).id), [id,id]);
  assert.deepEqual(observed.versions, [{version:3,current:true},{version:2,current:false},{version:1,current:false}]);
  assert.deepEqual(observed.content.map(r => r.status), [200,200,200]);
  assert.equal(observed.content[0].text, bytes[0]);
  assert.deepEqual(observed.content.slice(1).map(r => r.text).sort(), bytes.slice(1).sort());
  assert.deepEqual(observed.current, observed.content[2]);
}
