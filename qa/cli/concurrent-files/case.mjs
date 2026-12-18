import assert from 'node:assert/strict';
import { fingerprint } from './content.mjs';
export async function concurrentCase({ cli, versions, read }, observed, bytes) {
  observed.expected = bytes.map(value => fingerprint(Buffer.from(value)));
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
  const signatures = results => results.map(({size,sha256}) => ({size,sha256}));
  assert.deepEqual(signatures(observed.content.slice(0,1)), observed.expected.slice(0,1));
  const sorted = results => [...results].sort((a,b) => a.sha256.localeCompare(b.sha256));
  assert.deepEqual(sorted(signatures(observed.content.slice(1))), sorted(observed.expected.slice(1)));
  assert.deepEqual(observed.current, observed.content[2]);
}
