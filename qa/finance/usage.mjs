import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
process.umask(0o077);
const base=process.env.QA_BASE ?? 'http://127.0.0.1:25090';
assert.equal(new URL(base).hostname,'127.0.0.1');
const request=async(path, method='GET',body,key)=>{
 const r=await fetch(base+path,{method,headers:{...(key?{authorization:'Bearer '+key}:{}),'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 const data=await r.json().catch(()=>null);
 assert.ok(r.ok,method+' '+path.replace(/[a-f0-9-]{30,}/g,'<id>')+' HTTP '+r.status+' '+(data?.code??''));
 return {status:r.status,data};
};
const boot=(await request('/v1/bootstrap/complete','POST',{token:readFileSync('bootstrap-token','utf8'),admin_email:'finance@subkit-qa.example',tenant_name:'Synthetic Finance QA',llm_provider:'mock',llm_api_key:'mock'})).data;
const personal=(await request('/v1/identity/api-keys','POST',{owner_kind:'user',owner_id:boot.user_id,name:'Finance analyst fixture',expires_at:new Date(Date.now()+3600000).toISOString()},boot.api_key)).data.plaintext_key;
const sql=(query)=>execFileSync('docker',['exec','-i',process.env.QA_FINANCE_POSTGRES ?? 'subkit-cloud-finance-postgres-1','psql','-U','subkit','-d','subkit','-At','-v','ON_ERROR_STOP=1'],{input:query,encoding:'utf8'}).trim();
assert.match(boot.tenant_id,/^[a-f0-9-]{36}$/);
const tenant=boot.tenant_id;
const measured=[];
try {
 const chat=await request('/v1/conversations','POST',{title:'Synthetic finance metering'},personal);
 const id=chat.data.id??chat.data.conversation?.id;
 assert.match(id,/^[a-f0-9-]{36}$/);
 const sent=await request('/v1/conversations/'+id+'/messages','POST',{message:'Acknowledge this synthetic usage accounting check without tools.'},personal);
 measured.push({create_http:chat.status,append_http:sent.status});
} catch(error){measured.push({error:error.message});}
const countRows=()=>JSON.parse(sql(`SELECT coalesce(json_agg(row_to_json(t)),'[]') FROM (SELECT flow,model,prompt_tokens,completion_tokens,total_tokens,created_at FROM llm_usage WHERE tenant_id='${tenant}' ORDER BY id) t;`));
const live=countRows();
const special='qa, "quoted" model', zero='qa-zero', priced='qa-priced';
const prices=[{model:zero,input_per_mtok:0,output_per_mtok:0},{model:priced,input_per_mtok:10,output_per_mtok:20}];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await request('/v1/settings/tokens.prices?tenant='+tenant,'PUT',{value:prices},personal);
await request('/v1/settings/tokens.currency?tenant='+tenant,'PUT',{value:'EUR'},personal);
await wait(1600);
const at='2026-11-23T23:30:00.000Z';
const fixture=[
 ['before-week','2026-11-15T23:59:59.999Z',priced,16,1],
 ['week-start','2026-11-16T00:00:00.000Z',zero,21,7],
 ['before-24h','2026-11-22T23:29:59.999Z',special,41,11],
 ['24h-start','2026-11-22T23:30:00.000Z',priced,101,31],
 ['before-week-end','2026-11-22T23:59:59.999Z',zero,79,13],
 ['week-end','2026-11-23T00:00:00.000Z',special,83,17],
 ['24h-interior','2026-11-23T12:11:00.000Z',priced,100000,40000],
 ['24h-end','2026-11-23T23:30:00.000Z',priced,103,37],
];
const quote=s=>"'"+s.replaceAll("'","''")+"'";
sql(`INSERT INTO llm_usage (tenant_id,flow,model,prompt_tokens,completion_tokens,total_tokens,result,created_at,month_bucket) VALUES `+fixture.map(([,ts,model,i,o])=>`('${tenant}','conversation',${quote(model)},${i},${o},${i+o},'ok',${quote(ts)},202611)`).join(',')+';');
const stored=countRows();
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
const windows=[];
function visible(page,id){return page.getByTestId(id).filter({visible:true}).first();}
try{
 for(const locale of ['en-US','de-DE']){
  const context=await browser.newContext({locale,timezoneId:'UTC',acceptDownloads:true,viewport:{width:1440,height:1000}});
  const page=await context.newPage();
  const observed=[];
  page.on('response',r=>{const url=new URL(r.url());if(url.pathname==='/v1/stats/llm')observed.push({query:Object.fromEntries(url.searchParams),status:r.status()});});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await visible(page,'auth-provider-api-key').click();
  const key=page.locator('input[name=api_key]').filter({visible:true}).first();
  await key.fill(personal);
  await key.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=visible(page,'setup-skip');
  const ready=visible(page,'nav-settings');
  await ready.or(skip).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await ready.waitFor();
  await page.clock.setFixedTime(new Date(at));
  const usage=new URL('/cockpit/usage',base);
  await page.goto(usage.href,{waitUntil:'domcontentloaded'});
  await page.waitForURL(url=>url.origin===usage.origin && url.pathname===usage.pathname);
  await visible(page,'usage-tab-breakdown').click();
  for(const window of ['24h','lastWeek']){
   await visible(page,'usage-window-'+window).click();
   const kpi=visible(page,'usage-kpi-calls');
   await kpi.waitFor();
   const tech=visible(page,'usage-tech');
   if(!await tech.getByText(/Input tokens|Eingabe-Token/).isVisible())await tech.getByRole('button').first().click();
   await tech.getByText(/Input tokens|Eingabe-Token/).waitFor();
   const file=locale+'-'+window;
   await page.screenshot({path:'evidence/'+file+'.png',mask:[page.locator('input,textarea,[contenteditable=true]'),page.getByText('finance@subkit-qa.example',{exact:true})]});
   const ui={calls:await kpi.innerText(),cost:await visible(page,'usage-kpi-cost').innerText(),technical:await tech.innerText()};
   await visible(page,'usage-settings-menu').click();
   await visible(page,'usage-export').click();
   const [download]=await Promise.all([page.waitForEvent('download'),visible(page,'usage-export-run').click()]);
   assert.equal(await download.failure(),null);
   await download.saveAs('evidence/'+file+'.csv');
   const exportQuery=[...observed].reverse().find(x=>x.query.group_by?.includes('model')&&x.query.group_by?.includes('flow'));
   assert.ok(exportQuery,'grouped export API request recorded');
   const query=new URLSearchParams(exportQuery.query);
   const grouped=await request('/v1/stats/llm?'+query,'GET',undefined,personal);
   query.delete('group_by');
   const aggregate=await request('/v1/stats/llm?'+query,'GET',undefined,personal);
   windows.push({locale,window,file:download.suggestedFilename(),evidence_file:file+'.csv',ui,export_query:exportQuery,grouped:grouped.data,aggregate:aggregate.data});
   writeFileSync('evidence/usage.json',JSON.stringify({clock:at,timezone:'UTC',fixture,measured,live,stored,windows},null,2)+'\n');
  }
  await context.close();
 }
}finally{await browser.close();}
