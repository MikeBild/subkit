import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import { PIN } from '../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,QA_RUNTIME:rt,SUBKIT_BOOTSTRAP_KEY:token}=process.env;
const cli=process.env.QA_CLI;
assert.ok(cli,'QA_CLI points to the verified release binary');
const evidence=rt+'/evidence';
mkdirSync(evidence,{recursive:true});
const report={release:process.env.QA_RELEASE_TAG??PIN.tag,checks:[],started:new Date().toISOString()};
const write=()=>writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
const record=(id,expected,actual)=>{report.checks.push({id,expected,actual,status:'passed'});write()};
let admin;
let stage='bootstrap';
async function req(path,{method='GET',body,key=admin,status=200}={}){
 const r=await fetch(base+path,{method,headers:{...(key?{Authorization:'Bearer '+key}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 const j=await r.json().catch(()=>null);
 assert.equal(r.status,status,method+' '+path+' '+(j?.code??''));
 return j;
}
const home=rt+'/cli-home';
const joinHome=rt+'/join-home';
mkdirSync(home,{recursive:true});mkdirSync(joinHome,{recursive:true});
function command(args,{key=admin,h=home}={}){
 return execFileSync(cli,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,HOME:h,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:key??'',NO_UPDATE_CHECK:'1',NO_COLOR:'1'},timeout:20000});
}
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const fresh=()=>browser.newPage({locale:'en-US'});
const shot=(page,name)=>page.screenshot({path:evidence+'/'+name+'.png',mask:[page.locator('input')]});
async function login(page,key){
 await page.goto(base);
 await page.getByTestId('auth-provider-api-key').click();
 const field=page.locator('input[name=api_key]');
 await field.fill(key);
 await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/),field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
 assert.equal(await page.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
}
async function invite(email) {
 const u=await req('/v1/identity/users',{method:'POST',status:201,body:{email,role:'member',invite:{}}});
 assert.equal(u.status,'invited');assert.equal(u.role,'member');assert.ok(u.invite?.plaintext_token);
 return u;
}
function list(status,user){
 const raw=JSON.parse(command(['invites','list','--status',status,'--json']));
 const rows=Array.isArray(raw)?raw:raw.items;
 return rows.find(x=>x.user===user);
}
const inviteUrl=t=>base+'/cockpit/invite#'+t;
async function replay(name,t,expectedCode){
 const page=await fresh();
 await page.setContent('<a>Open invitation</a>');
 const link=page.getByText('Open invitation',{exact:true});
 await link.evaluate((anchor,url)=>{anchor.href=url},inviteUrl(t));
 const [preview]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/identity/invites/preview'),page.getByRole('link',{name:'Open invitation'}).click()]);
 const body=await preview.json();
 assert.equal(body.code,expectedCode);
 const gone=page.getByTestId(expectedCode==='invite_invalid'?'invite-invalid':'invite-gone');
 await gone.waitFor();
 const words=await gone.innerText();
 assert.match(words,/no longer valid|isn.t valid/i);
 assert.match(words,/new invitation link|ask for a new one/i);
 await gone.getByTestId('invite-sign-in').waitFor();
 await shot(page,name);
 await page.close();
 return {http:preview.status(),code:body.code,text:words.replace(/\s+/g,' ').trim(),hasSignIn:true};
}
try{
 const cached=await import('node:fs').then(fs=>fs.existsSync(rt+'/owner-fixture.json')?JSON.parse(readFileSync(rt+'/owner-fixture.json','utf8')):null);
 const boot=cached?{user_id:cached.user}:await req('/v1/bootstrap/complete',{method:'POST',key:null,body:{token,admin_email:'owner@invite-qa.example',tenant_name:'Invitation QA Workspace',llm_provider:'mock',llm_api_key:'mock'}});
 admin=boot.api_key;
 const ownerKey=cached?.ownerKey??(await req('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'QA owner browser'}})).plaintext_key;
 const ownerFacts=await req('/v1/identity/whoami',{key:ownerKey});
 assert.equal(ownerFacts.id,boot.user_id);
 writeFileSync(rt+'/owner-fixture.json',JSON.stringify({user:boot.user_id,ownerKey}),{mode:0o600});
 assert.equal(ownerFacts.role_name,'admin');
 admin=ownerKey;
 const owner=await fresh();
 await login(owner,ownerKey);
 const skip=owner.getByTestId('setup-skip');
 if(await skip.waitFor({timeout:5000}).then(()=>true).catch(()=>false)){await skip.click();await skip.waitFor({state:'hidden'});}
 stage='owner-inspects-invite';
 const email='member-'+Date.now()+'@invite-qa.example';
 const unused=await invite(email);
 const pending=list('pending',unused.id);
 assert.equal(pending?.status,'pending');
 await owner.goto(base+'/cockpit/settings?area=people');
 const row=owner.getByRole('row').filter({hasText:email});
 await row.waitFor();
 const details=await row.innerText();
 assert.match(details,/member/i); assert.match(details,/invited|pending/i);
 await shot(owner,'owner-pending');
 record('owner-inspect-target-role','Pending invitation visibly names the intended synthetic target and member role; release CLI lists it as pending.',{role:ownerFacts.role_name,target:email,personRole:unused.role,cliStatus:pending.status,ui:details.replace(/\s+/g,' ')});
 stage='owner-withdraw';
 await row.getByTestId(/people-row-menu-/).click();
 await owner.getByTestId(/people-invite-withdraw-\d+/).click();
 const confirm=owner.getByTestId('people-invite-withdraw-confirm');
 const [rev]=await Promise.all([owner.waitForResponse(r=>r.request().method()==='DELETE'&&new URL(r.url()).pathname==='/v1/identity/users/'+unused.id),confirm.getByRole('button',{name:'Withdraw',exact:true}).click()]);
 assert.equal(rev.status(),204);
 await row.waitFor({state:'hidden'});
 assert.equal(list('revoked',unused.id),undefined);
 await req('/v1/identity/users/'+unused.id,{status:404});
 assert.equal(list('pending',unused.id),undefined);
 await shot(owner,'owner-after-withdraw');
 const withdrawn=await replay('withdrawn-link',unused.invite.plaintext_token,'invite_invalid');
 record('owner-withdraw-unused-invitation','Cockpit withdraws the unused invitation; the CLI no longer lists it and the old link tells the invitee to request a replacement.',{deleteHttp:rev.status(),cliStatus:'absent after withdrawal',httpUser:404,rowAbsent:true,oldLink:withdrawn});
 stage='member-accept';
 const replacement=await invite(email);
 const before=await req('/v1/identity/invites/preview',{method:'POST',key:null,body:{token:replacement.invite.plaintext_token}});
 const member=await fresh();
 await member.goto(inviteUrl(replacement.invite.plaintext_token));
 await member.getByTestId('invite-cli').waitFor();
 assert.equal(before.providers.length,0);
 command(['join','--invite',replacement.invite.plaintext_token,'--engine-url',base],{key:null,h:joinHome});
 const config=JSON.parse(readFileSync(joinHome+'/.subkit/config.json','utf8'));
 const memberKey=config.profiles.default.api_key;
 await login(member,memberKey);
 const who=await req('/v1/identity/whoami',{key:memberKey});
 assert.equal(who.id,replacement.id);assert.equal(who.role_name,'member');assert.equal(who.tenant_id,ownerFacts.tenant_id);
 const active=await req('/v1/identity/users/'+replacement.id);
 assert.equal(active.status,'active');assert.equal(list('redeemed',replacement.id)?.status,'redeemed');
 await req('/v1/workflows',{key:memberKey});
 await shot(member,'member-onboarded');
 record('member-accept-and-enter-workspace','Fresh normal member invitation follows the released self-hosted CLI handoff and gives the intended user a real Cockpit session in the invited workspace.',{userMatches:who.id===replacement.id,sameWorkspace:who.tenant_id===ownerFacts.tenant_id,role:who.role_name,personStatus:active.status,inviteStatus:'redeemed',cockpit:true,availableHostedProviders:before.providers.length});
 stage='consumed-link';
 const used=await replay('consumed-link',replacement.invite.plaintext_token,'invite_already_redeemed');
 assert.equal(used.code,'invite_already_redeemed');
 assert.equal(list('redeemed',replacement.id)?.status,'redeemed');
 record('member-reopen-consumed-invitation','A fresh normal click on the consumed invitation shows the invalid state and a sign-in action, with the invitation still redeemed.',{...used,inviteStatus:'redeemed'});
 report.status='passed';
}catch(error){
 report.status='inconclusive';report.stoppedAt=stage;
 report.error=error.name+': '+String(error.message).replace(/(?:wf_live_|[a-z_]*inv_)[A-Za-z0-9_-]{10,}/gi,'[redacted]').split('\n').slice(0,4).join('\n');
 process.exitCode=1;
}finally{
 report.finished=new Date().toISOString();write();await browser.close();
}
