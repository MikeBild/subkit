import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const { QA_BASE: base, QA_USAGE_CLI: cli, QA_COMPOSE_PROJECT: project } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const started = new Date().toISOString();
const operations = [];
const cases = [];
const stats = '/v1/stats/llm';
const price = '/v1/settings/tokens.prices';
const currency = '/v1/settings/tokens.currency';
const guide = 'apps/engine/src/http/reference/usage-and-costs.en.md';
let fixtureError;
let evidenceError;

async function request(path, key, options = {}) {
  const method = options.method ?? 'GET';
  const response = await fetch(base + path, {
    method, headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}), ...options.headers },
    body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(25000),
  });
  operations.push({ method, path: path.split('?')[0], status: response.status, trace_id: response.headers.get('x-trace-id'),
    operation: options.operation ?? 'HTTP' });
  return response;
}

async function json(path, key, options, status = 200) {
  const response = await request(path, key, options);
  assert.equal(response.status, status, path.split('?')[0]);
  return response.json();
}

function cliReport(key, query) {
  const output = execFileSync(cli, ['stats', 'llm', '--json', ...Object.entries(query).flatMap(([name,value]) => [
    '--' + name.replaceAll('_','-'), value,
  ])], { encoding: 'utf8', timeout: 25000, env: {
    PATH: process.env.PATH, HOME: process.cwd() + '/home', SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: key,
    NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  operations.push({ method: 'GET', path: stats, status: 200, operation: 'CLI' });
  return JSON.parse(output);
}

async function mcp(key, arguments_) {
  let session;
  let protocol;
  async function rpc(method, params, id) {
    const response = await request('/mcp', key, { method: 'POST', operation: method,
      headers: { accept: 'application/json, text/event-stream',
        ...(session ? { 'Mcp-Session-Id': session } : {}),
        ...(protocol ? { 'MCP-Protocol-Version': protocol } : {}) },
      body: { jsonrpc: '2.0', ...(id ? { id } : {}), method, params } });
    session ||= response.headers.get('mcp-session-id');
    assert.equal(response.status, id ? 200 : 202);
    if (!id) return;
    let envelope;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      try {
        while (!envelope) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop();
          for (const frame of frames) {
            const lines = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim());
            if (!lines.length) continue;
            const candidate = JSON.parse(lines.join('\n'));
            if (candidate.id === id) envelope = candidate;
          }
        }
      } finally { await reader.cancel(); }
    } else {
      envelope = await response.json();
    }
    assert.equal(envelope?.id, id);
    assert.ok(!envelope.error, JSON.stringify(envelope.error));
    return envelope.result;
  }
  const init = await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'usage-series-qa', version: '1' },
  }, 1);
  protocol = init.protocolVersion;
  await rpc('notifications/initialized', undefined);
  const result = await rpc('tools/call', { name: 'get_llm_usage', arguments: arguments_ }, 2);
  assert.equal(Boolean(result.isError), false);
  return result.structuredContent ?? JSON.parse(result.content.find(entry => entry.type === 'text').text);
}

async function check(id, contract, expected, run) {
  const entry = { id, contract, expected, observed: {} };
  cases.push(entry);
  let verifiedWire = false;
  try {
    await run(entry.observed, () => { verifiedWire = true; });
    entry.status = 'passed';
  } catch (error) {
    entry.status = verifiedWire ? 'failed' : 'inconclusive';
    entry.assertion = error.message.replaceAll(base, '<loopback>');
  }
}

function evidence() {
  const logged = readFileSync('engine.private.log', 'utf8').split('\n').flatMap(line => {
    let e;
    try { e = JSON.parse(line); } catch { return []; }
    if (e.module !== 'http' || e.ts < started || !/^(?:[a-f0-9]{32}|cli-[a-z0-9]{16})$/.test(e.trace_id ?? '') ||
        !['request.started','request.completed'].includes(e.action) || !['/mcp',stats,price,currency].includes(e.path) &&
        !e.path?.startsWith('/v1/')) return [];
    return [{ ts:e.ts, action:e.action, method:e.method, path:e.path, status:e.status,
      trace_id:e.trace_id, execution_id:e.execution_id ?? null }];
  });
  writeFileSync('evidence/engine-requests.jsonl', logged.map(e => JSON.stringify(e)).join('\n') + '\n');
  const completed = logged.filter(row => row.action === 'request.completed');
  assert.equal(completed.length, operations.length);
  for (const [index, operation] of operations.entries()) {
    const event = completed[index];
    assert.deepEqual([event.path,event.method,event.status], [operation.path,operation.method,operation.status]);
    if (operation.trace_id) assert.equal(event.trace_id, operation.trace_id);
    if (operation.operation === 'CLI') assert.match(event.trace_id, /^cli-/);
    assert.ok(logged.some(row => row.action==='request.started' && row.trace_id===event.trace_id && row.ts<=event.ts));
    operation.trace_id = event.trace_id;
  }
}

try {
  const boot = await json('/v1/bootstrap/complete', null, { method:'POST', body:{
    token: readFileSync('bootstrap-token','utf8'), admin_email:'usage-series@example.test',
    tenant_name:'Synthetic Usage series', llm_provider:'mock', llm_api_key:'mock',
  } });
  const admin = boot.api_key;
  const tenant = boot.tenant_id;
  const user = boot.user_id;
  const key = (await json('/v1/identity/api-keys', admin, { method:'POST', body:{
    owner_kind:'user', owner_id:user, name:'Synthetic CLI and MCP reader',
  } }, 201)).plaintext_key;
  const cache = 'qa-discounted-cache';
  const local = 'qa-local-day';
  const euro = 'qa-eur-override';
  const catalog = 'gpt-4.1-mini';
  const setting = path => path + '?tenant=' + tenant;
  const configure = (path, value) => json(setting(path), admin, { method:'PUT', body:{value} });
  const prices = [
    {model:cache,input_per_mtok:10,output_per_mtok:20,cache_read_per_mtok:2},
    {model:local,input_per_mtok:10,output_per_mtok:0},
    {model:euro,input_per_mtok:10,output_per_mtok:0},
  ];
  await configure(price, prices);
  async function readActive(path, predicate) {
    let value;
    for (let attempt = 0; attempt < 20; attempt++) {
      value = await json(setting(path), key);
      if (predicate(value.value)) return value;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error('The effective ' + path + ' setting did not reach the configured value.');
  }
  const activePrices = await readActive(price, value =>
    prices.every(expected => value.some(rate => rate.model === expected.model &&
      rate.input_per_mtok === expected.input_per_mtok && rate.output_per_mtok === expected.output_per_mtok)));
  assert.equal(activePrices.value.length, prices.length);
  const rows = [
    ['2026-11-01T03:59:59.999Z',local,10000,0,0],
    ['2026-11-01T04:00:00.000Z',local,20000,0,0],
    ['2026-11-02T04:59:59.999Z',local,30000,0,0],
    ['2026-11-02T05:00:00.000Z',local,40000,0,0],
    ['2026-11-03T10:00:00.000Z',cache,100000,20000,50000],
    ['2026-11-04T10:00:00.000Z',cache,100000,20000,0],
    ['2026-11-05T10:00:00.000Z',euro,100000,0,0],
    ['2026-11-05T11:00:00.000Z',catalog,200000,0,0],
  ];
  const quote = value => "'" + value.replaceAll("'", "''") + "'";
  const sql = 'INSERT INTO llm_usage (tenant_id,user_id,actor_type,flow,model,prompt_tokens,completion_tokens,total_tokens,cache_read_tokens,result,created_at,month_bucket) VALUES ' +
    rows.map(([at,model,input,output,cached]) => '(' + [quote(tenant),quote(user),"'user'","'converse'",quote(model),
      input,output,input+output,cached,"'success'",quote(at),202611].join(',') + ')').join(',') + ';';
  execFileSync('docker',['exec','-i',project+'-postgres-1','psql','-U','subkit','-d','subkit','-qAt','-v','ON_ERROR_STOP=1'],{input:sql});
  writeFileSync('evidence/fixture.json',JSON.stringify(rows,null,2)+'\n');
  const http = (query, identity = admin) => json(stats+'?'+new URLSearchParams(query), identity);
  const range = (from,to,more={}) => ({bucket:'day',tz:'UTC',from,to,...more});
  const bucketView = report => report.groups.map(group => group.buckets.map(row => [row.ts.slice(0,10),row.calls,row.tokens.prompt]));

  await check('usage-report-empty-window-as-complete-zero-series',
    'apps/engine/src/http/reference/reference-files-results-signals.en.md:116-121',
    'An empty three-day window returns one group with three ordered zero days. The sparse request omits empty days, and an adjacent populated window remains visible.', async (o, ready) => {
      const blank = range('2026-10-26T00:00:00.000Z','2026-10-29T00:00:00.000Z');
      o.complete = await http(blank);
      o.sparse = await http({...blank,fill:'none'},key);
      o.cli = cliReport(key,blank);
      o.populated = await http(range('2026-11-03T00:00:00.000Z','2026-11-04T00:00:00.000Z',{fill:'none'}));
      ready();
      const zeros = [['2026-10-26',0,0],['2026-10-27',0,0],['2026-10-28',0,0]];
      assert.deepEqual(bucketView(o.complete),[zeros]);
      assert.deepEqual(bucketView(o.cli),[zeros]);
      assert.ok(o.sparse.groups.every(group => group.buckets.length === 0));
      assert.equal(o.complete.totals.calls.total,0);
      assert.equal(o.populated.totals.calls.total,1);
    });

  await check('usage-reconcile-dst-local-days-in-terminal-and-http', guide+':21-25,183-188',
    'New York local-day buckets around the fall clock change contain one boundary call on each adjacent day and two calls within the 25-hour day. The UTC control groups the same four rows differently.', async (o, ready) => {
      const filter = range('2026-10-31T04:00:00.000Z','2026-11-03T05:00:00.000Z',{model:local});
      const ny = {...filter,tz:'America/New_York'};
      o.local = await http(ny);
      o.cli = cliReport(key,ny);
      o.utc = await http({...filter,fill:'none'},key);
      o.calendar = rows.filter(row => row[1]===local).map(row => new Intl.DateTimeFormat('en-CA',
        {year:'numeric',month:'2-digit',day:'2-digit',timeZone:ny.tz}).format(new Date(row[0])));
      ready();
      assert.deepEqual(o.calendar,['2026-10-31','2026-11-01','2026-11-01','2026-11-02']);
      const expected = [['2026-10-31',1,10000],['2026-11-01',2,50000],['2026-11-02',1,40000]];
      assert.deepEqual(bucketView(o.local),[expected]);
      assert.deepEqual(bucketView(o.cli),[expected]);
      assert.deepEqual(bucketView(o.utc),[[['2026-11-01',2,30000],['2026-11-02',2,70000]]]);
      assert.equal(o.local.cost.amount,1);
    });

  await check('usage-reconcile-effective-cache-savings-across-mcp-http-cli',
    'apps/engine/src/knowledge/seeds/status-and-capabilities.md:118-127; '+guide+':183-185',
    'A 50,000-token cache read at 2 USD instead of 10 USD per million saves 0.40 USD. The uncached control saves zero. Formula, HTTP, MCP and CLI agree.', async (o, ready) => {
      const scope = range('2026-11-03T00:00:00.000Z','2026-11-04T00:00:00.000Z',{user_id:user});
      o.http = await http(scope);
      o.cli = cliReport(key,scope);
      o.control = await http({...scope,from:scope.to,to:'2026-11-05T00:00:00.000Z'});
      o.mcp = await mcp(key,{from:scope.from,to:scope.to,user_id:user});
      ready();
      const toolCost = (o.mcp.data ?? o.mcp).cost;
      assert.equal(o.http.cost.cache_savings,0.4);
      assert.equal(o.control.cost.cache_savings,0);
      assert.equal(o.http.cost.amount,1);
      assert.equal(o.control.cost.amount,1.4);
      assert.deepEqual(o.cli.cost,o.http.cost);
      assert.deepEqual(toolCost,o.http.cost);
    });

  await check('usage-reopen-non-usd-override-cost-in-fresh-cli',
    guide+':134-134,146-148,163-168; apps/engine/src/config/schema.ts:1155-1169',
    'After setting EUR, the explicit model override costs 1.00 EUR. The USD catalog model is listed as unpriced rather than converted. Independent settings and a fresh CLI confirm the report.', async (o, ready) => {
      const scope = range('2026-11-05T00:00:00.000Z','2026-11-06T00:00:00.000Z');
      o.before = await http(scope);
      o.write = await configure(currency,'EUR');
      o.immediate_setting = await json(setting(currency),key);
      o.immediate_report = await http(scope);
      o.effective_setting = await readActive(currency, value => value === 'EUR');
      o.after = await http(scope);
      o.cli = cliReport(key,scope);
      ready();
      assert.equal(o.before.cost.currency,'USD');
      assert.equal(o.before.cost.unpriced_calls,0);
      assert.ok(o.before.cost.price_sources.some(row => row.model===catalog && row.price_source==='catalog'));
      assert.equal(o.effective_setting.value,'EUR');
      assert.equal(o.after.cost.currency,'EUR');
      assert.equal(o.after.cost.amount,1);
      assert.equal(o.after.cost.unpriced_calls,1);
      assert.deepEqual(o.after.cost.unpriced_models,[catalog]);
      assert.deepEqual(o.cli.cost,o.after.cost);
    });
} catch (error) {
  fixtureError = error.message.replaceAll(base, '<loopback>');
} finally {
  try { evidence(); } catch (error) { evidenceError=error.message; }
  writeFileSync('evidence/result.json',JSON.stringify({ started, ended:new Date().toISOString(),
    release:process.env.QA_RELEASE_TAG, engine_sha256:process.env.QA_SIGNED_ENGINE_SHA,
    cli_sha256:createHash('sha256').update(readFileSync(cli)).digest('hex'), operations,cases,fixtureError,evidenceError },null,2)+'\n');
  if (fixtureError || evidenceError || cases.length!==4 || cases.some(row=>row.status!=='passed')) process.exitCode=1;
}
