import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
})).data;
import {mkdirSync, readdirSync, statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import { PIN } from '../release-pin.mjs';
const probeOnly=process.env.QA_CLIPPER_PROBE_ONLY==='1';
const headed=process.env.QA_CLIPPER_HEADED==='1';
assert.ok(!headed || process.env.DISPLAY, 'Headed Clipper runs require DISPLAY');
const report={release:PIN.tag,evidenceMode:probeOnly?'Independent Chromium extension policy probe':'Independent Chromium policy probe and released CLI installation',cases:[]};
const sha=data=>createHash('sha256').update(data).digest('hex');
const fileSha=file=>sha(readFileSync(file));
const exec=(executable,args,env=process.env)=>{
  const run=spawnSync(executable,args,{env,encoding:'utf8',timeout:25000});
  if(run.error) throw run.error;
  return {status:run.status,stdout:run.stdout,stderr:run.stderr};
};
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
const archive='subkit-clipper.zip';
const assets=JSON.parse(readFileSync('evidence/release.json')).asset_digests;
const binary=resolve('subkit-linux-x64');
const cliHome=resolve('clipper-cli-home');
mkdirSync(cliHome,{mode:0o700});
const env={PATH:process.env.PATH,HOME:cliHome,NO_COLOR:'1',NO_UPDATE_CHECK:'1',XDG_CONFIG_HOME:cliHome+'/config'};
const redact=text=>text.replaceAll(boot.api_key,'[key]').replaceAll(cliHome,'[cli-home]')
  .replaceAll(process.cwd(),'[runtime]').replace(/http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+/g,'http://$1:[port]');
const transcript=[];
function cli(...args){
  const result=exec(binary,args,env);
  transcript.push({command:args.map(redact),exit:result.status,stdout:redact(result.stdout),stderr:redact(result.stderr)});
  assert.equal(result.status,0,args.slice(0,2).join(' '));
  return result.stdout;
}
let context;
try {
  const response=await fetch(new URL('/install/clipper.zip',base));
  assert.equal(response.status,200);
  const bytes=Buffer.from(await response.arrayBuffer());
  report.engineArchive={http:response.status,sha256:sha(bytes)};
  assert.equal('sha256:'+sha(bytes),assets[archive]);
  writeFileSync(archive,bytes);
  const extract=resolve('release-extension');
  mkdirSync(extract);
  assert.equal(exec('unzip',['-q',archive,'-d',extract]).status,0);
  const manifest=JSON.parse(readFileSync(extract+'/manifest.json'));
  report.browser={version:exec(process.env.QA_CHROMIUM_EXECUTABLE,['--version']).stdout.trim(),manifestVersion:manifest.manifest_version,extensionVersion:manifest.version,headed};
  assert.equal(manifest.version,PIN.version);
  try {
    context=await chromium.launchPersistentContext(resolve('clipper-browser'),{
      executablePath:process.env.QA_CHROMIUM_EXECUTABLE,headless:!headed,
      args:['--disable-extensions-except='+extract,'--load-extension='+extract,'--no-proxy-server'],
    });
    const page=await context.newPage();
    await page.goto('chrome://policy/');
    const row=page.locator('policy-row').filter({hasText:'ExtensionInstallBlocklist'}).first();
    const policyPresent=await row.waitFor({state:'attached',timeout:5000}).then(()=>true, error=>{
      if(error.name==='TimeoutError') return false;
      throw error;
    });
    const facts=policyPresent ? await row.evaluate(el=>el.shadowRoot?.textContent||'') : '';
    if (headed && probeOnly) {
      const extensions=await context.newPage();
      await extensions.goto('chrome://extensions/');
      const developer=extensions.locator('#devMode');
      await developer.waitFor();
      if (await developer.getAttribute('aria-pressed') !== 'true') await developer.click();
      const load=extensions.locator('#loadUnpacked');
      await load.waitFor({state:'attached'});
      report.browser.loadUnpackedEnabled=await load.isEnabled() && await load.isVisible();
      await extensions.screenshot({path:'evidence/extension-manager.png'});
    }
    const worker=context.serviceWorkers().find(w=>w.url().endsWith('/'+manifest.background.service_worker)) ??
      await context.waitForEvent('serviceworker',{
        predicate:w=>w.url().endsWith('/'+manifest.background.service_worker),timeout:10000,
      }).catch(()=>null);
    report.browser.blockAll=/\[\s*"\*"\s*\]/.test(facts);
    report.browser.workerRegistered=Boolean(worker);
    if(policyPresent) await row.screenshot({path:'evidence/extension-policy.png'});
    const actual=worker ? 'The extension background service worker registered in the fresh browser profile.'
      : report.browser.blockAll ? 'The browser reports ExtensionInstallBlocklist ["*"] and no extension service worker registered.'
      : 'No extension service worker registered within the observation window. The cause is unconfirmed.';
    report.cases.push({id:'signed-extension-load',status:worker?'passed':'blocked',actual});
    if(worker && !probeOnly) {
      const settings=await context.newPage();
      const settingsUrl=new URL(manifest.options_ui.page,worker.url()).href;
      const destination='http://clipper-settings.invalid';
      const marker='synthetic-clipper-form-value';
      let destinationRequests=0;
      await context.route(destination+'/**',route=>{
        destinationRequests++;
        return route.abort();
      });
      await settings.goto(settingsUrl);
      const address=settings.locator('#engine-url');
      const key=settings.locator('#api-key');
      await address.fill(destination);
      await key.fill(marker);
      await settings.locator('#settings-form button[type=submit]').click();
      const error=settings.locator('#status[data-error="true"]');
      const visibleError=await error.textContent({timeout:5000}).catch(()=>null);
      const storageContainsInput=await settings.evaluate(async ({destination,marker})=>{
        const areas=await Promise.all([chrome.storage.local.get(null),chrome.storage.session.get(null)]);
        return areas.some(area=>[destination,marker].some(input=>JSON.stringify(area).includes(input)));
      },{destination,marker});
      await key.fill('');
      await settings.screenshot({path:'evidence/clipper-invalid-engine.png'});
      const expected='Reject a non-local HTTP Engine address, explain the HTTPS requirement, and discard the submitted connection without contacting that host.';
      const passed=['Nutze HTTPS oder HTTP auf localhost.','Use an HTTPS address or HTTP on localhost.'].includes(visibleError)
        && !storageContainsInput && destinationRequests===0;
      report.cases.push({id:'clipper-settings-reject-nonlocal-http',expected,status:passed?'passed':'failed',
        actual:{visibleError,storageContainsInput,destinationRequests},screenshot:'evidence/clipper-invalid-engine.png'});
      assert.ok(passed,expected);

      await address.fill(base.origin);
      await key.fill(boot.api_key);
      await settings.locator('#settings-form button[type=submit]').click();
      await settings.waitForFunction(() => {
        const status=document.querySelector('#status');
        return status?.dataset.error==='false' &&
          /Verbindung geprüft|Connection checked/.test(status.textContent||'');
      },null,{timeout:10000});
      // Compare the actual issued key in memory without including it in the report.
      const keyPlacement=await settings.evaluate(async issuedKey => {
        const local=JSON.stringify(await chrome.storage.local.get(null));
        const session=JSON.stringify(await chrome.storage.session.get(null));
        return {keyInLocal:local.includes(issuedKey),keyInSession:session.includes(issuedKey)};
      },boot.api_key);
      await settings.reload();
      await settings.waitForFunction(expectedUrl =>
        document.querySelector('#engine-url')?.value===expectedUrl &&
        Boolean(document.querySelector('#api-key')?.value),
      base.origin,{timeout:10000});
      const persistedEngine=await address.inputValue();
      const sessionKeyPresent=Boolean(await key.inputValue());
      await settings.screenshot({path:'evidence/clipper-connected.png'});
      const connected=keyPlacement.keyInLocal===false &&
        keyPlacement.keyInSession && persistedEngine===base.origin && sessionKeyPresent;
      report.cases.push({id:'clipper-settings-connect-and-reopen',
        expected:'Connect to the local Engine, show verified collection access, retain its address across reload, and keep the API key only in browser session storage.',
        status:connected?'passed':'failed',
        actual:{keyInLocal:keyPlacement.keyInLocal,keyInSession:keyPlacement.keyInSession,
          engineRetained:persistedEngine===base.origin,sessionKeyPresent},
        screenshot:'evidence/clipper-connected.png'});
      assert.ok(connected,'valid Clipper connection did not survive settings reload with session-only key');
      await settings.locator('#clear-key').click();
      await settings.waitForFunction(() => !document.querySelector('#api-key')?.value);
      const keyCleared=await settings.evaluate(async issuedKey => {
        const session=JSON.stringify(await chrome.storage.session.get(null));
        const local=JSON.stringify(await chrome.storage.local.get(null));
        return {absentFromSession:!session.includes(issuedKey),absentFromLocal:!local.includes(issuedKey)};
      },boot.api_key);
      await settings.reload();
      const emptyAfterReload=await key.inputValue()==='';
      const clearPassed=keyCleared.absentFromSession && keyCleared.absentFromLocal && emptyAfterReload;
      report.cases.push({id:'clipper-settings-clear-session-key',
        expected:'Clear the connected API key from browser session storage and keep it cleared after the settings page reopens.',
        status:clearPassed?'passed':'failed',
        actual:{...keyCleared,emptyAfterReload}});
      assert.ok(clearPassed,'Clipper key clear did not persist across settings reload');
    }
  } finally {
    if(context) await context.close();
  }
  report.unexecuted=['researcher category selection','selected paragraph collection',
      'independent curator source and reason review','knowledge confirmation and search',
      'default category after relaunch','whole-page capture'];
  if(!report.browser.workerRegistered) {
    report.journey='blocked_before_collection';
    process.exitCode=77;
    if(!probeOnly) report.cases.push({id:'clipper-settings-reject-nonlocal-http',status:'blocked',
      expected:'Open the released settings UI and reject the invalid Engine address.',
      actual:'The required extension worker did not register.'});
  } else {
    report.journey=probeOnly?'preflight_ready':'settings_checked_before_collection';
  }
  if(!probeOnly) {
    assert.equal('sha256:'+fileSha(binary),assets['subkit-linux-x64']);
    assert.equal(cli('--version').trim(),PIN.version);
    const primary=base.origin;
    const secondary=primary.replace('127.0.0.1','localhost');
    cli('login','--engine-url',primary,'--api-key',boot.api_key,'--profile','primary');
    cli('login','--engine-url',secondary,'--api-key',boot.api_key,'--profile','secondary');
    const configName='install-config.json';
    function verifyInstall(directory,expected){
      const names=readdirSync(directory,{recursive:true}).filter(n=>statSync(directory+'/'+n).isFile());
      const assetsFound=names.filter(name=>name!==configName);
      assert.deepEqual(assetsFound.sort(),readdirSync(extract,{recursive:true}).filter(name=>name!==configName && statSync(extract+'/'+name).isFile()).sort());
      for(const name of assetsFound) {
        const data=readFileSync(directory+'/'+name);
        assert.equal(data.includes(boot.api_key),false,'extension assets contain a key');
        assert.equal(fileSha(directory+'/'+name),fileSha(extract+'/'+name));
      }
      const config=JSON.parse(readFileSync(directory+'/'+configName));
      assert.deepEqual(config,{engine_url:expected});
      return {host:new URL(config.engine_url).hostname,filesChecked:assetsFound.length,credentialFields:[]};
    }
    cli('profile','use','primary');
    cli('clipper','install','--no-open');
    const first=verifyInstall(cliHome+'/.subkit/clipper',primary);
    cli('profile','use','secondary');
    cli('clipper','install','--no-open');
    const defaultAfterUpdate=verifyInstall(cliHome+'/.subkit/clipper',primary);
    const alternate=resolve('clipper-secondary');
    cli('clipper','install','--no-open','--dir',alternate);
    const second=verifyInstall(alternate,secondary);
    const custom=resolve('clipper-override');
    cli('clipper','install','--no-open','--dir',custom,'--engine-url',primary);
    const override=verifyInstall(custom,primary);
    const defaultAfterOverride=verifyInstall(cliHome+'/.subkit/clipper',primary);
    const alternateAfterOverride=verifyInstall(alternate,secondary);
    const status=cli('profile','list');
    report.cli={first,defaultAfterUpdate,second,override,defaultAfterOverride,alternateAfterOverride,activeSecondary:status.split('\n').some(line=>line.includes('secondary')&&line.includes('*'))};
    assert.equal(report.cli.activeSecondary,true);
    report.cases.push({id:'clipper-cli-profile-retarget-with-isolated-override',status:'passed',actual:'A fresh directory followed the active profile. Updating the existing directory preserved its destination and an explicit override affected only its new custom directory. First-run config contained only the Engine URL.'});
  }
} catch(error) {
  report.diagnostic=redact(String(error.message)).split('\n').slice(0,25).join('\n');
  process.exitCode=1;
} finally {
  report.transcript=transcript;
  save();
}
