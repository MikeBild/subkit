import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { readFileSync,writeFileSync } from 'node:fs';
const out=process.env.QA_RESULTS, base=process.env.QA_BASE;
assert.equal(new URL(base).hostname,'127.0.0.1');
const version=JSON.parse(readFileSync(out+'/release.json')).tag.replace(/^v/,'');
const now=()=>new Date().toISOString();
const report={started:now(),surface:'Engine HTTP',http:[],attempts:[]};
const hash=body=>createHash('sha256').update(body).digest('hex');
async function get(path,headers={}) {
  const url=new URL(path,base);
  assert.equal(url.origin,base);
  const id=randomBytes(16).toString('hex');
  const response=await fetch(url,{headers:{'x-trace-id':id,...headers},redirect:'manual',signal:AbortSignal.timeout(10000)});
  const bytes=Buffer.from(await response.arrayBuffer());
  const event={at:now(),method:'GET',path:url.pathname,status:response.status,traceId:response.headers.get('x-trace-id')??id};
  if (url.pathname === '/health') {
    report.livenessResponse={...event,logPolicy:'Engine logging middleware suppresses /health'};
  } else {
    report.http.push(event);
  }
  return {status:response.status,headers:response.headers,bytes,body:bytes.toString('utf8')};
}
async function goal(id,contract,expected,check) {
  const row={id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try {await check(row);row.status='passed';}
  catch(error){row.status=error.name==='AssertionError'?'failed':'inconclusive';row.error=String(error.message).slice(0,1000);}
}
const image='/docs-images/first-workflow-run-result.en.webp';
const green='/docs-images/first-workflow-run-result.de.webp';
const imageDoc='apps/engine/src/http/routes/docs-images.ts';
await goal('engine-http-doc-image-matching-etag-revalidates-without-body',imageDoc+':11-35,56-80',
  'A client presenting the current ETag gets HTTP 304 without WebP bytes, while a different ETag gets the full current image.',async row=>{
    const first=await get(image), etag=first.headers.get('etag');
    const same=await get(image,{'if-none-match':etag});
    const wrong=await get(image,{'if-none-match':'"irrelevant-fixture"'});
    row.actual={original:first.status,etag,digest:hash(first.bytes),revalidated:same.status,bytes:same.bytes.length,wrong:wrong.status,sameContent:wrong.bytes.equals(first.bytes)};
    assert.equal(first.status,200);assert.equal(etag,'"'+row.actual.digest+'"');
    assert.equal(same.status,304);assert.equal(same.bytes.length,0);assert.equal(same.headers.get('etag'),etag);
    assert.equal(wrong.status,200);assert.ok(row.actual.sameContent);
});
await goal('engine-http-doc-image-version-selects-immutable-cache',imageDoc+':14-23,61-79',
  'Only the matching content version uses immutable caching; an outdated or omitted version receives a short cache lifetime.',async row=>{
    const original=await get(green), current=hash(original.bytes).slice(0,12);
    const versioned=await get(green+'?v='+current);
    const stale=await get(green+'?v=outdated-synthetic');
    row.actual={plain:original.headers.get('cache-control'),versioned:versioned.headers.get('cache-control'),stale:stale.headers.get('cache-control'),
      statuses:[original.status,versioned.status,stale.status],sameBytes:versioned.bytes.equals(original.bytes)&&stale.bytes.equals(original.bytes)};
    assert.deepEqual(row.actual.statuses,[200,200,200]);assert.equal(row.actual.sameBytes,true);
    assert.equal(row.actual.versioned,'public, max-age=31536000, immutable');
    assert.equal(row.actual.plain,'public, max-age=300');assert.equal(row.actual.stale,row.actual.plain);
});
await goal('engine-http-doc-image-missing-address-recovers-with-current-image',imageDoc+':29-36,47-60,73-80',
  'An unavailable documentation screenshot returns a non-cacheable text 404, then a known published screenshot returns actual WebP bytes.',async row=>{
    const missing=await get('/docs-images/unknown-synthetic-asset.en.webp');
    const recovered=await get(image,{'accept':'image/webp'});
    row.actual={missing:missing.status,text:missing.body.trim(),cache:missing.headers.get('cache-control'),valid:recovered.status,
      type:recovered.headers.get('content-type'),magic:recovered.bytes.subarray(8,12).toString()};
    assert.equal(missing.status,404);assert.equal(row.actual.cache,'no-store');assert.match(row.actual.text,/^Not found:/);
    assert.equal(recovered.status,200);assert.equal(row.actual.type,'image/webp');assert.equal(row.actual.magic,'WEBP');
});
await goal('engine-http-embedded-compose-matches-signed-release-bytes','apps/engine/src/http/routes/compose.ts:6-33',
  'The public Compose document is the exact signed release asset and identifies its published media type and filename.',async row=>{
    const pin=JSON.parse(readFileSync(out+'/release.json'));
    const signed=pin.asset_digests['docker-compose.yml'].replace(/^sha256:/,'');
    const response=await get('/docker-compose.yml'), again=await get('/docker-compose.yml',{'cache-control':'no-cache'});
    row.actual={status:response.status,type:response.headers.get('content-type'),disposition:response.headers.get('content-disposition'),
      signed,served:hash(response.bytes),reloaded:hash(again.bytes)};
    assert.equal(response.status,200);assert.equal(again.status,200);assert.match(row.actual.type,/text\/yaml/);
    assert.equal(row.actual.disposition,'inline; filename="docker-compose.yml"');
    assert.equal(row.actual.served,signed);assert.equal(row.actual.reloaded,signed);
});
await goal('engine-http-status-probes-distinguish-liveness-and-readiness','apps/engine/src/http/routes/health.ts:25-83',
  'A healthy instance returns a minimal liveness result and a separate readiness result listing each actual dependency check.',async row=>{
    const health=await get('/health'), ready=await get('/ready');
    assert.equal(health.status,200);assert.equal(ready.status,200);
    const live=JSON.parse(health.body), details=JSON.parse(ready.body);
    row.actual={live,details,cache:[health.headers.get('cache-control'),ready.headers.get('cache-control')]};
    assert.deepEqual(live,{status:'ok',service:'subkit',version});
    assert.equal(details.service,live.service);assert.equal(details.version,live.version);assert.equal(details.status,'ready');
    assert.deepEqual(details.checks,{lifecycle:'pass',database:'pass',schema:'pass'});
    assert.deepEqual(details.failing,[]);assert.deepEqual(row.actual.cache,['no-store','no-store']);
});
await goal('engine-http-scraper-information-negotiates-readable-representations','apps/engine/src/http/routes/bot.ts:66-97',
  'The same public scraper information is available as actual HTML and as Markdown for a terminal client.',async row=>{
    const html=await get('/bot',{accept:'text/html'}), textMode=await get('/bot',{accept:'text/markdown'});
    row.actual={statuses:[html.status,textMode.status],html:html.headers.get('content-type'),
      terminal:textMode.headers.get('content-type'),hasOperator:[html.body,textMode.body].map(v=>v.includes(new URL(base).host)),
      repeatsBlockingRule:[html.body,textMode.body].map(v=>v.includes('Disallow: /'))};
    assert.deepEqual(row.actual.statuses,[200,200]);assert.match(row.actual.html,/text\/html/);assert.match(row.actual.terminal,/text\/markdown/);
    assert.match(html.body,/<h1>subkit-web-scraper<\/h1>/);assert.match(textMode.body,/^# subkit-web-scraper/);
    assert.deepEqual(row.actual.hasOperator,[true,true]);assert.deepEqual(row.actual.repeatsBlockingRule,[true,true]);
});
report.finished=now();
report.verdict_before_log_check=report.attempts.some(r=>r.status==='failed')?'failed':report.attempts.every(r=>r.status==='passed')?'passed':'inconclusive';
writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
