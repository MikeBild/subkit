import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const out = env.QA_VAULT_OUTPUT;
const release = JSON.parse(env.QA_RELEASE);
const fixtureA = env.QA_FIXTURE_A;
const fixtureB = env.QA_FIXTURE_B;
const prod = env.QA_FIXTURE_PROD;
const result = { release: release.tag, product_commit: release.product_commit, engine_sha256: env.QA_VAULT_ENGINE_SHA,
  machine_sha256: env.QA_VAULT_MACHINE_SHA,
  contract: 'https://github.com/MikeBild/subkit/blob/' + release.product_commit + '/apps/engine/src/http/reference/reference-vault.en.md',
  persona: 'Workspace administrator replacing an HTTP connector credential from Cockpit', operations: {} };
let key;
let browser;
let stage = 'setup';

async function api(path, { method = 'GET', body, credential = key, status = 200, environment } = {}) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(environment ? {'x-subkit-environment': environment} : {}), ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const value = await response.json().catch(() => null);
  assert.equal(response.status, status, method + ' ' + path + ' ' + (value?.code ?? '') +
    (response.ok ? '' : ' ' + (value?.message ?? '')));
  return value;
}
async function signIn(credential) {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(credential);
  await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2000 }).then(() => true, () => false)) await skip.click();
  return page;
}
function screenshot(page, name) {
  return page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input[name=api_key], input#connector-credential-secret')] });
}
function receiver() {
  return readFileSync(out + '/receiver.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
}
async function metadata(connector, credential) {
  const vault = await api('/v1/vault?kind=connector', { credential });
  const item = vault.items.find(row => row.connector?.id === connector);
  assert.ok(item, 'Vault lists the connector credential');
  const fresh = await api('/v1/vault/' + item.id, { credential });
  const summary = await api('/v1/connectors/' + connector + '/credential', { credential });
  const encoded = JSON.stringify([item, fresh, summary]);
  assert.ok(![fixtureA, fixtureB, prod].some(value => encoded.includes(value)), 'metadata response exposes fixture values');
  assert.equal(fresh.id, item.id);
  assert.equal(fresh.version, item.version);
  return { id: item.id, kind: item.kind, scope: item.scope, environment: item.environment,
    version: item.version, fields: item.fields, rotated_at: item.rotated_at, last_used_at: item.last_used_at,
    connector_summary: { mode: summary.mode, environment: summary.environment, updated_at: summary.updated_at } };
}

async function read(workflow, generation, environment, label, succeeds = true) {
  const started = await api('/v1/executions', { method: 'POST', environment, body: {
    source: 'saved', workflow_id: workflow, input: {}, idempotency_key: 'vault-read-' + label,
  } });
  const path = '/v1/executions/' + started.execution_id;
  for (let i = 0; i < 40; i++) {
    const detail = await api(path);
    if (!['queued', 'pending', 'running'].includes(detail.status)) {
      const step = (await api(path + '/steps')).items.find(row => row.step_key === 'read');
      assert.equal(detail.status, succeeds ? 'succeeded' : 'failed', step?.error?.code);
      assert.equal(step?.held, false);
      if (succeeds) assert.ok(JSON.stringify(step.output_preview).includes(generation), 'approved read returned the matching fixture generation');
      return { execution_id: started.execution_id, workflow_id: detail.workflow_id,
        version_id: detail.workflow_version_id, status: detail.status, generation, environment, step_error: step?.error?.code ?? null };
    }
    await pause(350);
  }
  throw new Error('Approved read did not settle');
}

try {
  assert.ok(fixtureA && fixtureB && fixtureA !== fixtureB);
  assert.equal((await api('/health')).version, subjectEngineVersion(env));
  const boot = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_VAULT_BOOTSTRAP, admin_email: 'vault-operator@example.test',
    tenant_name: 'Synthetic Vault QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const signedKey = async name => (await api('/v1/identity/api-keys', {
    method: 'POST', status: 201, credential: boot.api_key,
    body: { owner_kind: 'user', owner_id: boot.user_id, name },
  })).plaintext_key;
  key = await signedKey('Vault operator');
  const freshKey = await signedKey('Independent metadata readback');
  await api('/v1/settings/egress.mode', { method: 'PUT', body: { value: 'permissive' } });
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium',
    args: ['--no-sandbox', '--no-proxy-server'] });
  const page = await signIn(key);
  async function configure(environment, token) {
    const name = 'QA records ' + environment;
    const connector = await api('/v1/connectors', { method:'POST',status:201, body:{
      slug:'qa-records-'+environment,name,driver:'http',auth_type:'bearer',environment,base_url:env.QA_VAULT_PROVIDER,
    }});
    await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token}});
    const draft = await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:{
      name,slug:'qa-read-'+environment,steps:[{id:'read',kind:'request',method:'GET',connector_id:connector.id,path:'/'+environment+'/records'}],
    }}});
    const path='/v1/workflows/'+draft.workflow_id;
    const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment='+environment);
    const status=await page.evaluate(async ({path,body})=>{
      const bootstrap=await (await fetch('/v1/cockpit/bootstrap')).json();
      return (await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-subkit-csrf':bootstrap.csrf_token},body:JSON.stringify(body)})).status;
    },{path:path+'/activate-draft',body:{workflow_version_id:draft.version_id,expected_current_version_id:null,
      expected_manifest_digest:preview.digest,execution_environment:environment}});
    assert.equal(status,200,environment+' activation');
    return {connector:connector.id,workflow:draft.workflow_id,version:draft.version_id,name};
  }

  stage='seed and approve isolated readers';
  const dev=await configure('dev',fixtureA);
  const live=await configure('prod',prod);
  result.identities={dev,prod:live};
  const run=(lane,token,label,ok)=>read(lane==='dev'?dev.workflow:live.workflow,token,lane,label,ok);
  result.operations.baseline={
    dev:await run('dev','A','baseline-dev'),
    prod:await run('prod','PROD','baseline-prod'),
  };
  const prodBefore=await metadata(live.connector,freshKey);
  const devBefore=await metadata(dev.connector,freshKey);
  await page.goto(env.QA_BASE+'/cockpit/connectors');
  await page.getByText(dev.name,{exact:true}).filter({visible:true}).first().click();
  const route=new URL(page.url()).pathname;
  async function replace(screen, token, photo) {
    await screen.getByTestId('connector-credential-replace').click();
    await screen.locator('#connector-credential-secret').fill(token);
    await screenshot(screen, photo);
    const [saved]=await Promise.all([
      screen.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/connectors/'+dev.connector+'/credentials'),
      screen.getByTestId('connector-credential-save').click(),
    ]);
    assert.equal(saved.status(),201);
    await screen.getByTestId('connector-credential-sheet').waitFor({state:'hidden'});
    return saved.status();
  }
  stage='replace test credential and observe provider rejection';
  result.operations.update_http=await replace(page,fixtureB,'test-credential-replacement');
  result.operations.rejected={
    dev:await run('dev','B','rejected-dev',false),
    prod:await run('prod','PROD','during-prod'),
  };
  stage='restore previous test credential from a fresh session';
  const fresh=await signIn(freshKey);
  await fresh.goto(env.QA_BASE+route);
  result.operations.restore_http=await replace(fresh,fixtureA,'test-credential-restore');
  result.operations.recovered={
    dev:await run('dev','A','recovered-dev'),
    prod:await run('prod','PROD','recovered-prod'),
  };
  const prodAfter=await metadata(live.connector,freshKey);
  const devAfter=await metadata(dev.connector,freshKey);
  assert.equal(prodAfter.id,prodBefore.id);
  assert.equal(prodAfter.version,prodBefore.version);
  assert.equal(devAfter.id,devBefore.id);
  assert.equal(devAfter.version,devBefore.version+2);
  assert.equal(result.operations.recovered.dev.version_id,dev.version);
  assert.equal(result.operations.recovered.prod.version_id,live.version);
  result.metadata={dev:{before:devBefore,after:devAfter},prod:{before:prodBefore,after:prodAfter}};
  result.receiver=receiver();
  assert.deepEqual(result.receiver,[
    {lane:'dev',generation:'A',status:200},{lane:'prod',generation:'PROD',status:200},
    {lane:'dev',generation:'B',status:401},{lane:'prod',generation:'PROD',status:200},
    {lane:'dev',generation:'A',status:200},{lane:'prod',generation:'PROD',status:200},
  ]);
  result.status = 'passed';
} catch (error) {
  result.status = 'needs_triage';
  result.stage = stage;
  result.error = String(error.message).replaceAll(fixtureA ?? '', '[redacted]')
    .replaceAll(fixtureB ?? '', '[redacted]').replaceAll(prod ?? '', '[redacted]').replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1200);
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(out + '/observations.json', JSON.stringify(result, null, 2) + '\n');
}
