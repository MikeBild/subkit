import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { bootstrapCase, categoryCase, expectations, ids, verdict } from './cases.mjs';

const env = process.env;
const execute = promisify(execFile);
const wrong = randomBytes(32).toString('hex');
const mock = randomBytes(20).toString('hex');
const secrets = [wrong, mock, env.QA_FIRST_BOOTSTRAP];
const redact = value => {
  let text = String(value);
  for (const secret of secrets) if (secret) text = text.replaceAll(secret, '[redacted]');
  return text.replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1500);
};
const report = { release: JSON.parse(env.QA_RELEASE).tag, engine_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_sha256: env.QA_FIRST_CLI_SHA, cases: [] };
let admin;
const profilePath = env.QA_FIRST_CLI_HOME + '/.subkit/config.json';
const profileExists = () => existsSync(profilePath);
const profile = () => existsSync(profilePath) ? JSON.parse(readFileSync(profilePath, 'utf8')).profiles?.lifecycle ?? {} : null;
async function cli(row, args, key = admin) {
  const result = await execute(env.QA_FIRST_CLI, args, { timeout: 24000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, NO_UPDATE_CHECK: '1', NO_COLOR: '1',
    ...(key ? {SUBKIT_API_KEY:key,SUBKIT_ENGINE_URL:env.QA_BASE} : {}),
  }}).then(value => ({...value,exit:0}), error => {
    if (typeof error.code !== 'number' || error.killed) throw error;
    return {stdout:error.stdout ?? '',stderr:error.stderr ?? '',exit:error.code};
  });
  row.cli.push({args:args.map(redact),exit:result.exit,stdout:redact(result.stdout),stderr:redact(result.stderr)});
  return result;
}
async function http(row, path, expected = 200, body, key = admin) {
  const response = await fetch(env.QA_BASE + path, { method:body === undefined ? 'GET' : 'POST',
    headers:{...(key ? {authorization:'Bearer '+key} : {}),'content-type':'application/json'},
    body:body === undefined ? undefined : JSON.stringify(body),signal:AbortSignal.timeout(15000) });
  const data = await response.json();
  row.http.push({path,status:response.status,code:data?.code ?? data?.error?.code});
  assert.equal(response.status, expected, path + ' returned unexpected HTTP status');
  if (data?.plaintext_key) secrets.push(data.plaintext_key);
  return data;
}
const setup = (row, valid) => cli(row, ['init','--token',valid ? env.QA_FIRST_BOOTSTRAP : wrong,
  '--engine-url',env.QA_BASE,'--profile','lifecycle','--admin-email','lifecycle@example.test',
  '--tenant-name','Synthetic Lifecycle','--llm-provider','mock','--llm-api-key',mock]);
function save(row) {
  report.cases.push(row);
  writeFileSync(env.QA_FIRST_OUTPUT + '/' + row.id + '.json',JSON.stringify(row,null,2)+'\n');
  for (const name of ['result.json','spec-results.json']) writeFileSync(env.QA_FIRST_OUTPUT + '/' + name,JSON.stringify(report,null,2)+'\n');
}
save(await verdict(ids[0], expectations[0], async row => {
  admin = await bootstrapCase({setup,profile,profileExists,http},row);
  secrets.push(admin);
},redact));
if (!admin) save({id:ids[1],expected:expectations[1],status:'blocked',reason:'Bootstrap did not establish the verified administrator'});
else save(await verdict(ids[1],expectations[1],async row => {
  const users = await http(row,'/v1/identity/users');
  const user = users.items.find(item => item.email === 'lifecycle@example.test');
  assert.ok(user?.id,'Intended administrator must exist');
  await categoryCase({http,cli,userId:user.id},row);
},redact));
process.exitCode = report.cases.some(row => row.status === 'failed') ? 1 : report.cases.some(row => row.status === 'blocked') ? 77 : 0;
