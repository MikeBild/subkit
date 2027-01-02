import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import { PIN } from '../../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const rt=process.env.QA_RUNTIME,cli=process.env.QA_CLI;
assert.ok(rt&&cli,'QA_RUNTIME and QA_CLI required');
const evidence=rt+'/evidence', cache=rt+'/users.private.json';
const data={release:process.env.QA_RELEASE_TAG??PIN.tag,started:new Date().toISOString(),goals:[]};
const report=()=>writeFileSync(evidence+'/journey.json',JSON.stringify(data,null,2)+'\n');
let stage='fixture';
function record(id,expected,actual,status='passed'){data.goals.push({id,expected,actual,status});report()}
const envFor=n=>Object.fromEntries(readFileSync(rt+'/'+n+'.env','utf8').trim().split('\n').map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const digest=b=>createHash('sha256').update(b).digest('hex');
async function http(t,path,{method='GET',key=t.key,body,status=200}={}){
 const r=await fetch(t.base+path,{method,headers:{...(key?{Authorization:'Bearer '+key}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 const j=await r.json().catch(()=>null);
 assert.equal(r.status,status,method+' '+path+' '+(j?.code??''));
 return j;
}
async function bootstrap(n){
 const e=envFor(n);const t={base:e.QA_BASE,home:rt+'/home-'+n,name:'Synthetic workspace '+n.toUpperCase()};mkdirSync(t.home,{recursive:true});
 const existing=existsSync(cache)?JSON.parse(readFileSync(cache,'utf8')):{};
 if(existing[n]) return {...t,...existing[n]};
 const initial=await http(t,'/v1/bootstrap/complete',{method:'POST',key:null,body:{token:e.SUBKIT_BOOTSTRAP_KEY,admin_email:n+'@branding-qa.example',tenant_name:t.name,llm_provider:'mock',llm_api_key:'mock'}});
 const issued=await http(t,'/v1/identity/api-keys',{method:'POST',key:initial.api_key,status:201,body:{owner_kind:'user',owner_id:initial.user_id,name:'Branding QA administrator'}});
 const details={key:issued.plaintext_key};
 const who=await http(t,'/v1/identity/whoami',{key:details.key});
 assert.equal(who.role_name,'admin');details.tenant=who.tenant_id;
 existing[n]=details;writeFileSync(cache,JSON.stringify(existing),{mode:0o600});
 return {...t,...details};
}
function command(t,args,input){
 const r=spawnSync(cli,['branding',...args],{encoding:'utf8',input,timeout:20000,env:{...process.env,HOME:t.home,SUBKIT_ENGINE_URL:t.base,SUBKIT_API_KEY:t.key,NO_UPDATE_CHECK:'1',NO_COLOR:'1'}});
 assert.ifError(r.error);
 if(r.status!==0) throw new Error('branding '+args[0]+' exit='+r.status+' '+String(r.stdout||r.stderr).slice(0,200));
 return r.stdout;
}
const get=t=>JSON.parse(command(t,['get']));
const update=(t,v)=>JSON.parse(command(t,['update','-'],JSON.stringify(v)));
const reset=(t,r)=>JSON.parse(command(t,['reset',String(r)]));
const keep={operation:'keep'};
const logo=theme=>({operation:'replace',mime_type:'image/jpeg',content_base64:readFileSync(evidence+'/'+theme+'.jpg').toString('base64')});
const payload=(revision,name,subtitle,palette,logos={light:keep,dark:keep})=>({revision,display_name:name,subtitle,palette,logos});
function png(bytes){
 assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
 assert.ok(Math.max(width,height)<=512 && Math.min(width,height)>0);
 assert.equal(bytes.includes(Buffer.from('SYNTHETIC')),false);
 return {width,height,sha256:digest(bytes)};
}
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
async function login(t,scheme='light'){
 const p=await browser.newPage({locale:'en-US',colorScheme:scheme,viewport:{width:1350,height:900}});
 p.setDefaultTimeout(10000);await p.goto(t.base);await p.getByTestId('auth-provider-api-key').click();
 const field=p.locator('input[name=api_key]');await field.fill(t.key);
 await Promise.all([p.waitForURL(/\/cockpit(?:[/?#]|$)/),field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
 const skip=p.getByTestId('setup-skip');
 if(await skip.waitFor({timeout:3000}).then(()=>true).catch(()=>false)){await skip.click();await skip.waitFor({state:'hidden'});}
 assert.equal(await p.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
 return p;
}
// The workspace mark with its logo lives in the installed Cockpit; the browser rail holds the workspace switcher.
async function openInstalled(t,scheme){
 const p=await login(t,scheme);
 const start=await p.evaluate(async()=>{
  const {csrf_token}=await(await fetch('/v1/cockpit/bootstrap')).json();
  const r=await fetch('/v1/cockpit/installations',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf_token},body:'{}'});
  return {http:r.status,url:(await r.json()).start_url};
 });
 assert.equal(start.http,200);
 await p.goto(t.base+start.url);
 return p;
}
const screenshot=(p,name)=>p.screenshot({path:evidence+'/'+name+'.png'});
async function mark(p,name,theme,allowThemeFallback=false){
 const w=p.getByTestId('cockpit-wordmark-name');
 await w.waitFor();
 const wordmark=(await w.innerText()).trim();
 if(name) assert.equal(wordmark,name);
 const icon=p.getByTestId('cockpit-wordmark-icon');
 if(!theme){await icon.locator('svg').waitFor();return {wordmark,fallbackIcon:true,palette:await p.locator('html').getAttribute('data-brand-palette')}}
 const img=icon.locator('img');await img.waitFor();
 const b=await img.evaluate(async i=>{await i.decode();const r=await fetch(i.currentSrc);return {url:i.currentSrc,status:r.status,bytes:[...new Uint8Array(await r.arrayBuffer())]}});
 assert.equal(b.status,200);
 const requestedTheme=new URL(b.url).searchParams.get('theme');
 if(!allowThemeFallback) assert.equal(requestedTheme,theme);
 return {wordmark,theme,requestedTheme,palette:await p.locator('html').getAttribute('data-brand-palette'),...png(Buffer.from(b.bytes))};
}
try {
 if (process.env.QA_BRANDING_SINGLE_LOGO === '1') {
  const tenant = await bootstrap('a');
  const initial = get(tenant);
  assert.deepEqual(initial.logos, {light: false, dark: false});
  const saved = update(tenant, payload(initial.revision, null, 'Single synthetic logo', 'teal', {light: logo('light'), dark: keep}));
  const persisted = await http(tenant, '/v1/tenant/branding');
  assert.equal(persisted.revision, saved.revision);
  const proof = {};
  const expected = 'A workspace with one logo uses the same normalized PNG in both fresh Cockpit theme sessions and both documented CLI logo reads.';
  for (const theme of ['light', 'dark']) {
   const page = await openInstalled(tenant, theme);
   await screenshot(page, 'single-logo-' + theme);
   const target = evidence + '/single-logo-' + theme + '.png.cli';
   const cockpit = await mark(page, null, theme, true);
   const pinned = target + '.explicit';
   command(tenant, ['logo', theme, '--revision', String(saved.revision), '--output', pinned]);
   proof[theme] = {cockpit, explicitRevision: png(readFileSync(pinned))};
   try {
    command(tenant, ['logo', theme, '--output', target]);
    proof[theme].cli = png(readFileSync(target));
   } catch (error) {
    proof[theme].error = error.message.split('\n')[0];
   }
  }
  const lightDigest = proof.light.cli?.sha256;
  const equivalent = Boolean(lightDigest && ['light', 'dark'].every(theme =>
   proof[theme].cli?.sha256 === lightDigest && proof[theme].cockpit?.sha256 === lightDigest));
  record('branding-single-logo-remains-visible-across-themes', expected, {revision: persisted.revision, logos: persisted.logos, themes: proof}, equivalent ? 'passed' : 'failed');
  data.status = equivalent ? 'passed' : 'failed';
  if (!equivalent) process.exitCode = 1;
 } else {
 const a=await bootstrap('a'),b=await bootstrap('b');assert.notEqual(a.tenant,b.tenant);
 const path='/v1/tenant/branding';
 let initial=get(a); const second=get(b);
 if(initial.configured && process.env.QA_RESET_SYNTHETIC_BASELINE==='1') initial=reset(a,initial.revision);
 assert.deepEqual(initial,await http(a,path));assert.deepEqual(second,await http(b,path));
 assert.equal(initial.configured,false);assert.equal(second.configured,false);
 const bpage=await openInstalled(b);const bBefore=await mark(bpage,b.name);
 await screenshot(bpage,'tenant-b-before');
 stage='customize';
 const original='Juniper Lab',newer='Juniper Lab Revised';
 const saved=update(a,payload(initial.revision,original,'Synthetic design lab','teal',{light:logo('light'),dark:logo('dark')}));
 assert.equal(saved.revision,initial.revision+1);assert.equal(saved.display_name,original);assert.equal(saved.palette,'teal');assert.deepEqual(saved.logos,{light:true,dark:true});
 assert.deepEqual(saved,await http(a,path));assert.deepEqual(saved,get(a));
 const pages={light:await openInstalled(a,'light'),dark:await openInstalled(a,'dark')};
 const proofs={};
 const wordmarks={};
 for(const theme of ['light','dark']){
  const out=evidence+'/'+theme+'-normalized.png';
  command(a,['logo',theme,'--revision',String(saved.revision),'--output',out]);
  const cliPng=png(readFileSync(out));await pages[theme].reload();
  const cockpit=await mark(pages[theme],null,theme);
  assert.equal(cockpit.palette,'teal');assert.equal(cockpit.sha256,cliPng.sha256);
  assert.ok(await pages[theme].getByText('Synthetic design lab',{exact:true}).first().isVisible());
  const [width,height]=theme==='light'?[512,256]:[256,512];
  assert.equal(cliPng.width,width);assert.equal(cliPng.height,height);
  const view=await pages[theme].evaluate(async()=>{const x=await (await fetch('/v1/cockpit/bootstrap')).json();return {tenantName:x.tenant.display_name,brandingName:x.branding.display_name}});
  wordmarks[theme]={visible:cockpit.wordmark,...view};
  proofs[theme]={cliPng,cockpit};await screenshot(pages[theme],'tenant-a-'+theme);
 }
 assert.notEqual(proofs.light.cliPng.sha256,proofs.dark.cliPng.sha256);
 record('branding-customize-visible-theme-logos','Release CLI saves the subtitle, palette and two logos. Fresh Cockpit reload shows matching light/dark normalized PNG and teal palette.',{before:initial.revision,after:saved.revision,configured:saved.configured,proofs});
 record('branding-wordmark-name-visible','The workspace name is the visible wordmark in fresh signed-in Cockpit contexts; the deprecated branding name stays readable.',{savedName:saved.display_name,wordmarks},Object.values(wordmarks).every(x=>x.visible===a.name&&x.brandingName===saved.display_name)?'passed':'failed');
 stage='isolation';
 assert.deepEqual(get(b),second);await bpage.reload();const bAfter=await mark(bpage,b.name);assert.deepEqual(bAfter,bBefore);
 assert.equal(await bpage.getByTestId('branding-attribution').count(),0);
 await screenshot(bpage,'tenant-b-after');
 record('branding-second-tenant-unaffected','Independent tenant B retains its original branding metadata and visible default after changes in A.',{tenantsDistinct:a.tenant!==b.tenant,before:bBefore,after:bAfter,revision:second.revision});
 stage='stale-editor';
 const editor=pages.light;
 await editor.goto(a.base+'/cockpit/settings?area=workspace');
 await editor.getByTestId('branding-subtitle').fill('An obsolete local edit');
 const latest=update(a,payload(saved.revision,newer,'Newer revision wins','indigo'));
 assert.equal(latest.revision,saved.revision+1);
 const [conflict]=await Promise.all([editor.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===path),editor.getByTestId('settings-save').click()]);
 const conflictBody=await conflict.json();
 assert.equal(conflict.request().postDataJSON().revision,saved.revision);
 assert.equal(conflict.status(),409);
 await editor.getByTestId('branding-error').waitFor();
 const conflictText=await editor.getByTestId('branding-error').innerText();
 assert.match(conflictText,/reload|changed|saved/i);
 assert.deepEqual(get(a),latest);
 await screenshot(editor,'stale-editor-conflict');
 await editor.getByTestId('branding-reload').click();
 await editor.getByTestId('branding-subtitle').evaluate(el=>el.value).then(async value=>{
  if(value!=='Newer revision wins')await editor.waitForFunction(()=>document.querySelector('[data-testid=branding-subtitle]')?.value==='Newer revision wins');
 });
 record('branding-stale-editor-protects-newer-revision','A Cockpit draft based on the old revision receives 409; the current values survive and Reload offers the latest subtitle.',{submitted:saved.revision,current:latest.revision,http:conflict.status(),code:conflictBody.code,feedback:conflictText,currentName:latest.display_name,afterReload:await editor.getByTestId('branding-subtitle').inputValue()});
 stage='reset';
 const cleared=reset(a,latest.revision);
 assert.equal(cleared.configured,false);assert.equal(cleared.revision,latest.revision+1);
 assert.equal(cleared.display_name,null);assert.equal(cleared.subtitle,null);assert.equal(cleared.palette,null);
 assert.deepEqual(cleared.logos,{light:false,dark:false});assert.deepEqual(cleared,await http(a,path));
 await pages.dark.reload();
 const fallback=await mark(pages.dark,a.name);assert.equal(fallback.palette,null);
 assert.equal(await pages.dark.getByTestId('branding-attribution').count(),0);
 await screenshot(pages.dark,'tenant-a-reset');
 const restored=update(a,payload(cleared.revision,original,'Synthetic design lab','teal',{light:logo('light'),dark:logo('dark')}));
 assert.equal(restored.revision,cleared.revision+1);
 await pages.dark.reload();const again=await mark(pages.dark,null,'dark');
 assert.equal(again.sha256,proofs.dark.cliPng.sha256);assert.equal(again.palette,'teal');
 await screenshot(pages.dark,'tenant-a-restored');assert.deepEqual(get(b),second);
 record('branding-reset-restores-defaults-and-can-reapply','Reset at the current revision restores default wordmark, icon and palette. A fresh update can restore the fixture branding.',{before:latest.revision,reset:cleared.revision,reapplied:restored.revision,fallback,restored:again});
 data.status=data.goals.some(x=>x.status==='failed')?'failed':'passed';
 if(data.status==='failed')process.exitCode=1;
 }
} catch(error) {
 data.status='inconclusive';data.stoppedAt=stage;
 data.error=String(error.message).replace(/wf_live_[A-Za-z0-9_-]+/g,'[redacted]').split('\n').slice(0,8).join('\n');
 process.exitCode=1;
} finally {data.finished=new Date().toISOString();report();await browser.close()}
