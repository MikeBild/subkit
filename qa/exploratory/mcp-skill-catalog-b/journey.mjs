import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'MCP skill catalog and independent Engine HTTP', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');
let cookie, prefix, csrf, browser, editorContext;

async function http(path, { method = 'GET', body, key, session, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? id, code: result?.code ?? null });
  return { status: response.status, result, response };
}

async function ok(path, options, status = 200) {
  const out = await http(path, options);
  if (out.status !== status) throw new Error(methodLabel(options) + ' ' + path + ' returned ' + out.status + ' ' + (out.result?.code ?? ''));
  return out.result;
}

function methodLabel(options) {
  return options?.method ?? 'GET';
}

async function goal(id, contract, expected, check) {
  const row = { id, contract, expected, status: 'inconclusive' };
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) {
    row.error = String(error.message).slice(0, 900);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

try {
  const boot=await ok('/v1/bootstrap/complete',{method:'POST',body:{
    token:env.QA_SKILL_BOOTSTRAP, admin_email:'synthetic-owner@example.test', tenant_name:'Synthetic skill catalog',
    llm_provider:'mock',llm_api_key:'mock',
  }});
  const admin={key:boot.api_key};
  async function keyFor(id,name){
    return (await ok('/v1/identity/api-keys',{...admin,method:'POST',body:{
      owner_kind:'user',owner_id:id,name,scopes:['*','mcp:authoring','mcp:admin'],
    }},201)).plaintext_key;
  }
  const author={key:await keyFor(boot.user_id,'Fixture skill editor')};
  const other=await ok('/v1/identity/users',{...admin,method:'POST',body:{
    email:'skill-observer@example.test',display_name:'Independent skill reader',role:'admin',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:other.invite.plaintext_token}});
  assert.notEqual(boot.user_id,other.id);
  const peer={key:await keyFor(other.id,'Independent skill reader')};
  const setting='/v1/settings/server.public_base_url';
  await ok(setting,{...admin,method:'PUT',body:{value:base}});
  // A settings write can return before the Engine applies the new revision.
  for (let attempt = 0; attempt < 40; attempt++) {
    const live = await ok(setting, admin);
    report.fixturePublicUrlConfigured = typeof live.value === 'string' && live.value.replace(/\/$/, '') === base;
    if (report.fixturePublicUrlConfigured) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(report.fixturePublicUrlConfigured,true);
  const client = new Client(base,'Synthetic skill curator',author.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const route='/v1/skills';
  const api='apps/engine/src/api/operations/skills.ts';
  const fixture=async (title,extra={})=>ok(route,{...author,method:'POST',body:{
    title,scope:'global',status:'active',body:'Zürich — prüfe Belege für José.',
    examples:['Beispiel: 10,50 €'],best_practices:['Vor dem Speichern prüfen'],
    pitfalls:['Keine doppelten Einträge'],doc_refs:['Handbuch § 4'],...extra,
  }},201);
  const detail=id=>ok(route+'/'+id,peer);
  const relevant=({body,examples,best_practices,pitfalls,doc_refs})=>({body,examples,best_practices,pitfalls,doc_refs});
  const inventory=params=>tool('list_all_skills',params);
  const scoped=params=>tool('list_skills',params);
  async function edit(id,body) {
    const pending=await client.call('update_skill',{id,...body},{includeProtocolStatus:true});
    const row=report.attempts.at(-1);
    row.edit={status:pending.status??null,ok:pending.ok??null,error:pending.error??pending.data?.error??null,protocolError:pending.protocol_error};
    let result=pending;
    if(pending.status==='needs_confirm'){
      if (typeof pending.approval_url!=='string' || !pending.approval_url) throw new Error('No hosted approval URL returned by the configured Engine');
      const destination=new URL(pending.approval_url,base);
      if(destination.origin!==base) throw new Error('Approval is not on the isolated Engine');
      if (!editorContext) {
        const { chromium } = createRequire(import.meta.url)('playwright');
        browser ??= await chromium.launch({executablePath: env.QA_CHROMIUM_EXECUTABLE});
        const context = await browser.newContext({locale: 'en-US'});
        try {
          const login = await context.newPage();
          await login.goto(base+'/cockpit');
          await login.getByTestId('auth-provider-api-key').click({timeout:8000});
          const field = login.locator('input[name=api_key]').filter({visible:true}).first();
          await field.fill(author.key);
          await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
          await login.waitForURL(/\/cockpit(?:[/?#]|$)/,{timeout:8000});
          await field.waitFor({state:'hidden',timeout:8000});
          await login.close();
          editorContext = context;
        } catch (error) {
          await context.close();
          throw error;
        }
      }
      const page = await editorContext.newPage();
      const observed=[];
      const capture=async response=>{
        const url=new URL(response.url());
        if(url.origin!==base||!url.pathname.includes('approv'))return;
        report.http.push({at:now(),path:url.pathname,method:response.request().method(),status:response.status(),
          surface:'Cockpit document',traceId:(await response.allHeaders())['x-trace-id']});
      };
      page.on('response',response=>observed.push(capture(response)));
      try {
        await page.goto(destination.href);
        await page.getByRole('button',{name:'Allow once',exact:true}).click({timeout:10000});
        await page.getByRole('heading',{name:'Allowed',exact:true}).waitFor({timeout:10000});
        row.edit.approval='Allow once';
        result=await client.call('confirm_tool_call',{tool:'update_skill',confirm_id:pending.tool_call_id},{includeProtocolStatus:true});
      } finally {
        await Promise.all(observed);
        await page.close();
      }
    }
    row.edit.final={status:result.status??null,ok:result.ok??null,error:result.data?.error??result.error??null,
      updated:result.data?.updated??result.updated??null,protocolError:result.protocol_error};
    if(result.protocol_error||row.edit.final.updated!==true) throw new Error('No accepted skill update: '+JSON.stringify(row.edit.final));
    return result.data??result;
  }
  const mcpDetail=async id=>(await tool('get_skill',{id})).skill;
  const a=await fixture('QA Catalog Alpha',{category:'finance-qa'});
  const b=await fixture('QA Catalog Bravo',{category:'logistics-qa'});
  const c=await fixture('QA Catalog Charlie',{category:'finance-qa'});
  const ids=rows=>rows.map(r=>r.id);
  await goal('mcp-skill-inventory-reconstructs-title-ordered-pages',api+':175-207',
    'Follow the continuation offset through the title-ordered skill inventory and reconstruct the same ordered collection as a second identity over HTTP.',async row=>{
      const want=await ok(route+'?sort=title&order=asc&limit=500',peer);
      let offset=0;
      const pages=[],got=[];
      for(let i=0;i<25;i++){
        const page=await inventory({limit:2,offset});
        pages.push({offset:page.offset,total:page.total,hasMore:page.has_more,next:page.next_offset??null,count:page.skills?.length});
        assert.equal(page.offset,offset);assert.equal(page.total,want.total);
        assert.ok(page.skills.length<=2);got.push(...page.skills);
        if(!page.has_more) break;
        assert.equal(page.next_offset,offset+page.skills.length);assert.ok(page.next_offset>offset);
        offset=page.next_offset;
      }
      row.actual={pages,expected:want.items.map(x=>x.title),actual:got.map(x=>x.title)};
      assert.ok(pages.length>1);assert.equal(pages.at(-1).hasMore,false);
      assert.equal(pages.at(-1).next,null);assert.deepEqual(ids(got),ids(want.items));
    });
  await goal('mcp-skill-detail-preserves-localized-guidance-and-references',api+':265-274',
    'A full MCP read preserves the body, structured examples, best practices, pitfalls and reference text independently stored via HTTP.',async row=>{
      const got=await mcpDetail(a.id), peerRead=await detail(a.id);
      row.actual={mcp:relevant(got),independent:relevant(peerRead)};
      assert.equal(got.id,a.id);assert.deepEqual(row.actual.mcp,relevant(a));assert.deepEqual(row.actual.mcp,row.actual.independent);
      assert.match(got.body,/Zürich.*José/);assert.deepEqual(got.doc_refs,['Handbuch § 4']);
    });
  await goal('mcp-skill-title-only-edit-preserves-stored-guidance',api+':319-338',
    'A title-only tool update leaves the body, examples and other omitted guidance unchanged even after another identity opens the record.',async row=>{
      const title='QA Catalog Zürich — revised';
      const old=await detail(a.id);
      await edit(a.id,{title});
      const shown=await mcpDetail(a.id), after=await detail(a.id), sibling=await detail(b.id);
      row.actual={old:old.title,mcp:shown.title,saved:after.title,sibling:sibling.title,guidance:relevant(after)};
      assert.equal(shown.title,title);assert.equal(after.title,title);assert.equal(sibling.title,b.title);
      assert.deepEqual(relevant(after),relevant(old));
    });
  await goal('mcp-skill-explicit-empty-examples-clears-obsolete-instructions',api+':319-338; apps/engine/src/skills/types.ts:369-379',
    'An explicit empty examples array clears the list rather than being ignored; best practices, pitfalls, and references survive.',async row=>{
      const before=await detail(b.id);
      await edit(b.id,{examples:[]});
      const shown=await mcpDetail(b.id), after=await detail(b.id);
      row.actual={before:relevant(before),mcp:relevant(shown),after:relevant(after)};
      assert.ok(before.examples.length>0);assert.deepEqual(after.examples,[]);assert.deepEqual(shown.examples,[]);
      assert.deepEqual(relevant(after),{...relevant(before),examples:[]});
    });
  await goal('mcp-skill-category-list-excludes-neighboring-block','apps/engine/src/conversations/tools/list-skills.ts:7-42',
    'Filtering applicable skills by catalog block includes the two matching fixtures but excludes the applicable skill in the neighboring block.',async row=>{
      const all=await scoped({}), matching=await scoped({category:'finance-qa'});
      const independent=await ok(route+'?category=finance-qa&status=active',peer);
      const included=ids(matching.skills).sort();
      row.actual={unfiltered:ids(all.skills),filtered:included,independent:ids(independent.items).sort()};
      assert.ok(ids(all.skills).includes(b.id));assert.deepEqual(included,[a.id,c.id].sort());
      assert.deepEqual(included,row.actual.independent);
    });
  await goal('mcp-skill-archive-preserves-admin-inventory-not-applicable-list',api+':176-181,319-327; apps/engine/src/skills/service.ts:787-840',
    'An archived skill stays in the tenant inventory and is independently readable as archived, but is no longer offered as applicable guidance.',async row=>{
      const before=await scoped({category:'finance-qa'});
      await edit(c.id,{status:'archived'});
      const after=await scoped({category:'finance-qa'}), admin=await inventory({limit:200}), peerRead=await detail(c.id);
      row.actual={before:ids(before.skills),after:ids(after.skills),inventory:ids(admin.skills).includes(c.id),status:peerRead.status};
      assert.ok(row.actual.before.includes(c.id));assert.ok(row.actual.after.includes(a.id));
      assert.ok(!row.actual.after.includes(c.id));assert.equal(row.actual.inventory,true);assert.equal(peerRead.status,'archived');
    });
} catch (error) {
  report.setup_error = String(error.message).slice(0,800);
} finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
