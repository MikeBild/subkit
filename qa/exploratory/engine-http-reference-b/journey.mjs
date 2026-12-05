import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { readFileSync,writeFileSync } from 'node:fs';
const out=process.env.QA_RESULTS, base=process.env.QA_BASE;
assert.equal(new URL(base).hostname,'127.0.0.1');
const release=JSON.parse(readFileSync(out+'/release.json'));
const version=release.tag.replace(/^v/,'');
const now=()=>new Date().toISOString();
const report={started:now(),surface:'Engine HTTP',http:[],attempts:[]};
const hash=body=>createHash('sha256').update(body).digest('hex');
async function get(path,headers={}) {
  const url=new URL(path,base);
  assert.equal(url.origin,base);
  const id=randomBytes(16).toString('hex');
  const response=await fetch(url,{headers:{'x-trace-id':id,...headers},redirect:'manual',signal:AbortSignal.timeout(10000)});
  const bytes=Buffer.from(await response.arrayBuffer());
  report.http.push({at:now(),method:'GET',path:url.pathname,status:response.status,traceId:response.headers.get('x-trace-id')??id});
  return {status:response.status,headers:response.headers,bytes,body:bytes.toString('utf8')};
}
async function goal(id,contract,expected,check) {
  const row={id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try {await check(row);row.status='passed';}
  catch(error){row.status=error.name==='AssertionError'?'failed':'inconclusive';row.error=String(error.message).slice(0,1000);}
}
const root='apps/engine/src/http/routes/root.ts';
const llms='apps/engine/src/http/routes/llms-txt.ts';
const docs='/llms.txt', alias='/.well-known/llms.txt', full='/llms-full.txt';
const readCliLink=index=>index.match(/\(([^)]+\/llms\/cli\.md)\)/)?.[1];
const plain={'accept':'text/markdown'};
await goal('http-reference-browser-root-redirect-is-not-cached',root+':113-124,183-197',
  'A browser receives a temporary, non-cacheable Cockpit redirect, while a Markdown client at the same URL receives the actual index.',async row=>{
  const browser=await get('/',{accept:'text/html','sec-fetch-mode':'navigate'});
  const terminal=await get('/',plain);
  row.actual={browser:browser.status,target:browser.headers.get('location'),cache:browser.headers.get('cache-control'),vary:browser.headers.get('vary'),terminal:terminal.status,type:terminal.headers.get('content-type'),index:terminal.body.includes('/llms.txt')};
  assert.equal(row.actual.browser,302);assert.equal(row.actual.target,'/cockpit');assert.equal(row.actual.cache,'no-store');
  assert.match(row.actual.vary,/accept/i);assert.match(row.actual.vary,/sec-fetch-mode/i);
  assert.equal(row.actual.terminal,200);assert.match(row.actual.type,/text\/markdown/);assert.equal(row.actual.index,true);
});
await goal('http-reference-well-known-index-mirrors-canonical-index',llms+':112-126',
  'The well-known discovery route and the canonical index return the same Markdown bytes.',async row=>{
  const a=await get(alias),b=await get(docs);
  row.actual={alias:a.status,canonical:b.status,aliasHash:hash(a.bytes),canonicalHash:hash(b.bytes),type:a.headers.get('content-type')};
  assert.equal(a.status,200);assert.equal(b.status,200);assert.match(row.actual.type,/text\/markdown/);
  assert.equal(row.actual.aliasHash,row.actual.canonicalHash);
});
await goal('http-reference-indexed-chapters-match-full-download',llms+':99-107,128-141,254-262',
  'The CLI chapter linked by the text index matches the CLI source section of the complete download.',async row=>{
  const index=await get(docs),link=readCliLink(index.body);
  assert.ok(link,'CLI link missing from index');
  const chapter=await get(link), bundle=await get(full);
  const section=bundle.body.split('<!-- Source: cli.md -->\n\n')[1]?.split(/<!-- Source: /)[0]?.trimEnd();
  row.actual={chapter:chapter.status,bundle:bundle.status,link:new URL(link).pathname,chapterHash:hash(chapter.body.trimEnd()),corpusSectionHash:section?hash(section):null};
  assert.equal(chapter.status,200);assert.equal(bundle.status,200);assert.ok(section);
  assert.equal(row.actual.chapterHash,row.actual.corpusSectionHash);
});
await goal('http-reference-bilingual-bundle-preserves-translated-chapter',llms+':157-174,187-192',
  'The JSON documentation bundle provides both localized Desktop sign-in chapters and puts its release version in the HTTP header.',async row=>{
  const a=await get('/docs.json',{accept:'application/json','accept-language':'de'}),b=await get('/docs.json',{accept:'application/json','accept-language':'en'});
  assert.equal(a.status,200);assert.equal(b.status,200);
  const bundle=JSON.parse(a.body),page=bundle.pages.find(p=>p.slug==='desktop-sign-in'),en=page?.locales.en,de=page?.locales.de;
  row.actual={versions:[a.headers.get('x-subkit-docs-version'),b.headers.get('x-subkit-docs-version')],locales:bundle.locales,en:en?.title,de:de?.title,headings:[en?.headings.length,de?.headings.length],sameBundle:hash(a.bytes)===hash(b.bytes),hasTopLevelVersion:Object.hasOwn(bundle,'version')};
  assert.deepEqual(bundle.locales,['en','de']);assert.deepEqual(row.actual.versions,[release.version,release.version]);
  assert.equal(row.actual.sameBundle,true);assert.equal(row.actual.hasTopLevelVersion,false);
  assert.ok(en?.title&&de?.title&&en.title!==de.title&&en.body!==de.body);
  assert.ok(en.headings.length>0&&de.headings.length>0);
});
await goal('http-reference-service-descriptor-verifies-downloaded-bytes',llms+':143-154,194-224',
  'A caller can verify the bytes of the linked documentation bundle, canonical index, and complete text export against the live service descriptor.',async row=>{
  const receipt=await get('/.well-known/service-descriptor.json');
  assert.equal(receipt.status,200);
  const descriptor=JSON.parse(receipt.body);
  const match=[];
  for(const key of ['docs_json','llms_txt','llms_full_txt']){
    const entry=descriptor.artifacts[key];
    const data=await get(entry.url);
    match.push({key,status:data.status,reported:entry.sha256,computed:hash(data.bytes)});
  }
  row.actual={descriptor:descriptor.version,match};
  assert.equal(descriptor.version,version);
  assert.ok(match.every(r=>r.status===200&&r.reported===r.computed&&/^[0-9a-f]{64}$/.test(r.reported)));
});
await goal('http-reference-unknown-chapter-recovers-via-index',llms+':254-262',
  'An unknown standalone chapter returns 404 with a usable index address from which a valid chapter opens.',async row=>{
  const unknown=await get('/llms/qa-umlaut-%C3%BC-nicht-vorhanden.md');
  const hint=unknown.body.match(/See (\/llms\.txt) /)?.[1];
  row.actual={unknown:unknown.status,hint,body:unknown.body};
  assert.equal(unknown.status,404);assert.equal(hint,docs);
  const index=await get(hint),link=readCliLink(index.body);
  assert.equal(index.status,200);assert.ok(link);
  const chapter=await get(link);
  row.actual.recovered={path:new URL(link).pathname,status:chapter.status,nonempty:chapter.body.length>0};
  assert.deepEqual(row.actual.recovered,{path:'/llms/cli.md',status:200,nonempty:true});
});
report.finished=now();
report.verdict_before_log_check=report.attempts.some(r=>r.status==='failed')?'failed':report.attempts.every(r=>r.status==='passed')?'passed':'inconclusive';
writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
