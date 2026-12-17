import assert from 'node:assert/strict';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { concurrentCase } from './case.mjs';
import { readContent } from './content.mjs';
import { writeFileSync } from 'node:fs';


const env = process.env;
const out = env.QA_FIRST_OUTPUT;
const expected = 'Two successful concurrent replacements retain three readable versions under one file ID.';
const report = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [{ id: 'cli-concurrent-file-replacements-retain-three-readable-versions',
    expected, basis: ['apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md:65-95',
      'apps/engine/src/api/operations/files.ts:365-371'], status: 'blocked', cli: [], http: [], observed: {} }] };
const row = report.cases[0];
const observed = row.observed;
let actor;

async function http(path, { key = actor, method = 'GET', body, privateResponse = false } = {}) {
  const res = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(12000), headers: {
    'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  row.http.push({ method, path, status: res.status });
  if (path.endsWith('/content')) return readContent(res);
  const data = await res.json();
  if (!privateResponse && data.code) row.http.at(-1).code = data.code;
  return { status: res.status, data };
}

async function cli(...args) {
  const result = await promisify(execFile)(env.QA_FIRST_CLI,args,{encoding:'utf8',timeout:24000,env:{
    PATH:env.PATH,HOME:env.QA_FIRST_CLI_HOME,SUBKIT_ENGINE_URL:env.QA_BASE,
    SUBKIT_API_KEY:actor,NO_COLOR:'1',NO_UPDATE_CHECK:'1',
  }}).then(p => ({...p,exit:0}), error => {
    if(typeof error.code !== 'number' || error.killed) throw error;
    return {exit:error.code,stdout:error.stdout ?? '',stderr:error.stderr ?? ''};
  });
  row.cli.push({args,...result});
  return result;
}

try {
  const boot = await http('/v1/bootstrap/complete', { method: 'POST', privateResponse: true, body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'versions@example.test',
    tenant_name: 'Synthetic file versions', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  assert.equal(boot.status, 200);
  actor = boot.data.api_key;
  const person = await http('/v1/identity/api-keys', { method: 'POST', privateResponse: true, body: {
    owner_kind: 'user', owner_id: boot.data.user_id, name: 'Synthetic file curator',
  } });
  assert.equal(person.status, 201);
  actor = person.data.plaintext_key;
  const member = await http('/v1/identity/users', { method: 'POST', privateResponse: true, body: {
    email: 'versions-reader@example.test', display_name: 'Versions reader', role: 'member', invite: {},
  } });
  assert.equal(member.status, 201);
  const redeemed = await http('/v1/identity/invites/redeem', { method: 'POST', privateResponse: true,
    body: { token: member.data.invite.plaintext_token } });
  assert.equal(redeemed.status, 200);
  const issued = await http('/v1/identity/api-keys', { method: 'POST', privateResponse: true, body: {
    owner_kind: 'user', owner_id: member.data.id, name: 'Synthetic independent version reader', scopes: ['file:read'],
  } });
  assert.equal(issued.status, 201);
  const reader = issued.data.plaintext_key;
  await allowWorkspaceEgressWithKey(env.QA_BASE, actor);
  observed.downloads_authorized = true;

  const bytes = ['Original warehouse file\n','Change from warehouse Álpha\n','Change from warehouse 東京\n'];
  for (const [i,name] of ['original','alpha','bravo'].entries()) writeFileSync(name+'.txt',bytes[i]);
  await concurrentCase({
    cli: args => cli(...args),
    versions: async id => {
      const result = await http('/v1/files/'+id+'/versions',{key:reader});
      assert.equal(result.status,200);
      return result.data.items.map(({version,current}) => ({version,current}));
    },
    read: (id,version) => http('/v1/files/'+id+(version ? '/versions/'+version : '')+'/content',{key:reader}),
  }, observed, bytes);
  row.status = 'passed';
} catch (error) {
  row.status = error.code === 'ENOENT' || error.name === 'TimeoutError' || error.cause?.code === 'ECONNREFUSED' ? 'blocked' : 'failed';
  row.actual = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0,1200);
  row.reason = row.actual;
  process.exitCode = row.status === 'blocked' ? 77 : 1;
} finally {
  for (const name of ['result.json','spec-results.json',row.id+'.json']) writeFileSync(out+'/'+name,JSON.stringify(report,null,2)+'\n');
}
