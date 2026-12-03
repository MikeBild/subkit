import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const { QA_BASE: base, QA_AGENT_OUTPUT: evidence, SUBKIT_BOOTSTRAP_KEY: bootstrapToken, QA_AGENT_CLI: cli } = process.env;
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const result = { observations: [] };
const wire = [];
const save = (name, value) => writeFileSync(evidence + '/' + name + '.json', JSON.stringify(value, null, 2)+'\n');
const QA_BASE = base;
let admin, browser;
async function request(path, { expected, method='GET', key=admin, body }={}) {
  const res = await fetch(base+path,{
    method, signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body && JSON.stringify(body),
  });
  const json = await res.json().catch(()=>null);
  if (expected) assert.ok([expected].flat().includes(res.status),method+' '+path+' HTTP '+res.status+' '+(json?.code||''));
  return {status:res.status, json};
}

async function createUser(email, role) {
  const user = (await request('/v1/identity/users', {method:'POST',expected:201,body:{email,display_name:role,role,invite:{}}})).json;
  await request('/v1/identity/invites/redeem',{method:'POST',expected:200,key:null,body:{token:user.invite.plaintext_token}});
  return user;
}

async function issueKey(user,name,scopes) {
  return (await request('/v1/identity/api-keys',{method:'POST',expected:201,body:{
    owner_kind:'user',owner_id:user,name,...(scopes?{scopes}:{}),expires_at:new Date(Date.now()+45*60000).toISOString(),
  }})).json.plaintext_key;
}

async function cockpit(browser, key) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(),302);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(await page.evaluate(async()=> (await fetch('/v1/cockpit/bootstrap')).status),200);
  const skip=page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:4500}).then(()=>true).catch(()=>false)) {
    await skip.click();
    await skip.waitFor({state:'hidden'});
  }
  return page;
}

const intake = '/v1/intake/items';
const knowledge = '/v1/knowledge-sources';
const proposals = '/v1/intake/proposals';
async function confirmInCockpit(page,item,proposal) {
  await page.goto(base+'/cockpit/intake/'+item+'?tab=review&proposal='+proposal);
  const confirm=page.getByTestId('intake-proposal-'+proposal+'-confirm');
  await confirm.waitFor({timeout:12000});
  await confirm.click();
  const path=proposals+'/'+proposal+'/confirm';
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path,{timeout:15000}),
    page.getByTestId('intake-proposal-'+proposal+'-confirm-dialog-confirm').click({timeout:10000}),
  ]);
  assert.equal(response.status(),200);
}

class Client {
  constructor(persona, key) { this.persona = persona; this.key = key; this.id = 0; }
  async rpc(method, params, notification = false) {
    const id = notification ? undefined : ++this.id;
    const response = await fetch(QA_BASE + '/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
        ...(this.protocol ? { 'MCP-Protocol-Version': this.protocol } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(25000),
    });
    this.session ||= response.headers.get('mcp-session-id');
    const log = { persona: this.persona, method, http: response.status, id, tool: params?.name, arguments: params?.arguments };
    wire.push(log);
    assert.equal(response.status, notification ? 202 : 200);
    if (notification) return;
    let envelope;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        let buffer = '';
        while (!envelope) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split(/\r?\n\r?\n/);
          buffer = messages.pop();
          for (const message of messages) {
            const rows = message.split(/\r?\n/).filter(row => row.startsWith('data:'));
            if (!rows.length) continue;
            const candidate = JSON.parse(rows.map(row => row.slice(5).trim()).join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else envelope = await response.json();
    assert.equal(envelope?.id, id);
    assert.ok(!envelope.error, JSON.stringify(envelope.error));
    if (method === 'tools/call') log.response = envelope.result;
    return envelope.result;
  }
  async initialize() {
    const initial = await this.rpc('initialize', {
      protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'subkit-qa-business-reads', version: '1.0.0' },
    });
    this.protocol = initial.protocolVersion;
    await this.rpc('notifications/initialized', undefined, true);
    const tools = [];
    let cursor;
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    this.tools = tools;
    save('catalog-' + this.persona, { initial, tools: tools.map(({name,inputSchema}) => ({name,inputSchema})) });
  }
  async call(name, args) {
    assert.ok(this.tools.some(tool => tool.name === name), name + ' is visible for ' + this.persona);
    const result = await this.rpc('tools/call', { name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    if (result.structuredContent) return result.structuredContent;
    const text = result.content.find(item => item.type === 'text').text;
    return JSON.parse(text);
  }
}

const home = process.cwd() + '/home';
const cliEnv = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: home+'/.config',
  CODEX_HOME: home+'/.codex', NO_COLOR:'1', NO_UPDATE_CHECK:'1' };
const repoA = process.cwd()+'/inventory-project';
const repoB = process.cwd()+'/research-project';
function command(repo, args, json=true) {
  try {
    const out = execFileSync(cli, args, { cwd:repo, env:cliEnv, timeout:20000, encoding:'utf8', stdio:['ignore','pipe','pipe'] });
    return json ? JSON.parse(out) : out;
  } catch (error) {
    throw new Error('CLI '+args.slice(0,2).join(' ')+' returned '+(error.status??error.code));
  }
}
function briefing(repo) {
  const data = command(repo,['agent','briefing','--json']);
  return { domains:data.domains, knowledge_sources:data.knowledge_sources,
    used_tokens:data.used_tokens, hasSkillsFull:Array.isArray(data.skills_full) };
}
try {
  const boot=(await request('/v1/bootstrap/complete',{method:'POST',expected:200,body:{
    token:bootstrapToken,admin_email:'curator@subkit-qa.example',tenant_name:'Synthetic coding agent QA',llm_provider:'mock',llm_api_key:'mock',
  }})).json;
  admin=boot.api_key;
  const curator=await issueKey(boot.user_id,'Human confirmation');
  const agent=await issueKey(boot.user_id,'Project profile and MCP');
  for (const repo of [repoA,repoB]) {
    mkdirSync(repo);
    execFileSync('git',['init','-q'],{cwd:repo,env:cliEnv});
  }
  command(repoA,['login','--engine-url',base,'--profile','qa-project','--api-key',agent],false);
  const emptyHome=home+'/unconfigured';
  mkdirSync(emptyHome);
  const untouched=execFileSync(cli,['status'],{cwd:repoA,encoding:'utf8',timeout:20000,
    env:{...cliEnv,HOME:emptyHome,XDG_CONFIG_HOME:emptyHome+'/.config',CODEX_HOME:emptyHome+'/.codex'}});
  assert.ok(!untouched.includes('qa-project') && !untouched.includes(base));
  const status=command(repoA,['status'],false);
  result.observations.push({profile_match:status.includes('qa-project'),engine_match:status.includes(base),empty_home_excludes_target:true});
  assert.ok(result.observations[0].profile_match && result.observations[0].engine_match);
  command(repoA,['agent','init','--domains','inventory'],false);
  command(repoB,['agent','init','--domains','research'],false);
  const mcp=new Client('project-profile',agent);
  await mcp.initialize();
  const slug='titanium-checklist';
  const marker='titaniumquartz';
  const title='Titanium checklist';
  const note='Always verify '+marker+' before packaging.';
  const captured=(await request(intake,{method:'POST',expected:201,body:{
    client_request_id:randomUUID(),category:'inventory',title,source_url:'https://example.test/qa-titanium',captured_at:new Date().toISOString(),body:note,
  }})).json;
  const authoring=await issueKey(boot.user_id,'Selected review authoring',['mcp:authoring','intake:read','intake:write']);
  const author=new Client('review-authoring',authoring);
  await author.initialize();
  const review=await author.call('conversation_start',{
    intake_item_ids:[captured.id],
    message:'Review only the selected synthetic inventory note and recommend a source for human confirmation.',
  });
  assert.ok(review.conversation_id);
  assert.equal(review.conversation_path, "/cockpit/chat/" + review.conversation_id);
  result.observations.push({selected_intake_id:captured.id,review});
  const search=async query=>mcp.call('search_knowledge',{query});
  const before=await search(marker);
  assert.ok(!JSON.stringify(before).includes(title));
  const proposal=(await request(proposals,{key:agent,method:'POST',expected:201,body:{
    item_ids:[captured.id],title,body:note,target:{name:title,category:'inventory',tags:['domain:inventory']},
  }})).json;
  const draft = {A:briefing(repoA),B:briefing(repoB),mcp:await search(marker)};
  assert.ok(!JSON.stringify(draft).includes(title) && !JSON.stringify(draft).includes(slug));
  result.observations.push({draft,proposal_status:proposal.status});
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const page=await cockpit(browser,curator);
  await confirmInCockpit(page,captured.id,proposal.id);
  const final=(await request(proposals+'/'+proposal.id,{key:agent,expected:200})).json;
  const metadata=(await request(knowledge+'/'+final.confirmed_target_id,{key:agent,expected:200})).json;
  const citation=await search(marker);
  const positive=briefing(repoA), negative=briefing(repoB);
  result.observations.push({proposal_status:final.status,source_id:metadata.id,citation,positive,negative});
  assert.ok(positive.knowledge_sources.includes(metadata.slug ?? slug));
  assert.ok(!negative.knowledge_sources.includes(metadata.slug ?? slug));
  assert.ok(JSON.stringify(citation).includes(title));
  assert.ok(JSON.stringify(citation).includes(metadata.id) || JSON.stringify(citation).includes(metadata.slug ?? slug));
  command(repoA,['agent','init','--domains','inventory,supply'],false);
  const extended=briefing(repoA), other=briefing(repoB);
  assert.deepEqual(extended.domains,['inventory','supply']);
  assert.deepEqual(other.domains,['research']);
  result.observations.push({extended,other});
  result.status='passed';
} catch (error) {
  result.status='needs_triage';
  result.error=String(error.message).split('\n')[0].replace(/https?:\/\/127\.0\.0\.1:\d+/g,'<fixture>');
  process.exitCode=1;
} finally {
  await browser?.close();
  save('journey',result);
  save('mcp',wire);
}
