import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { assertionSource, sourceProof, stdioSteps } from '../../lib/stdio-journey.mjs';

export const ID = 'container-admin-tests-stdio-connector';

export function firstDeviation(o, flip = false) {
  if (o.before !== 1) return 'fixture start control missing or duplicated';
  if (o.setting !== 'on') return 'stdio setting did not read back as on';
  if (!o.confirmed) return 'the second admin did not confirm this command';
  if (o.http !== 200) return 'connector test did not return a probe result';
  if (flip) return o.ok === true && o.after > o.before ? null : 'flipped expectation required a successful fixture start';
  if (o.ok !== false) return 'container did not return a refused probe';
  if (o.code !== 'mcp_stdio_unavailable_in_container') return 'missing Docker refusal reason';
  if (o.after !== o.before) return 'the fixture started during the connector test';
  return null;
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API on Docker';
  const row = { id: ID, status: 'inconclusive', persona: 'Workspace administrator',
    goal: 'Find out whether a local MCP server can be used from my Docker installation.',
    action: 'Turn stdio on, have another admin confirm the exact fixture command, then test its connection.',
    expected: 'An engine in a Docker container refuses stdio.',
    expected_source: sourceProof(86, 'An engine in a Docker container refuses stdio.'),
    refusal_source: sourceProof(127, 'mcp_stdio_unavailable_in_container'),
    source_proof: assertionSource(import.meta.url, 'if (o.after !== o.before)'),
    runner: 'bulk-retest-linux with Docker Compose',
    second_channel: 'Fixture start journal, tested inside the Engine container as the release user, and Engine request log' };
  await runJourney(row, async () => {
    const nonce = process.env.QA_STDIO_NONCE;
    const stdio = stdioSteps(journey, process.env.QA_RUNTIME + '/starts.jsonl');
    const controls = stdio.starts();
    if (controls.length !== 1 || controls[0].argv[0] !== nonce)
      throw new Error('The fixture did not record the launch control in the Docker container');
    const boot = await journey.ok('/v1/bootstrap/complete', { method: 'POST', body: {
      token: process.env.QA_BOOTSTRAP_KEY, admin_email: 'qa-docker@example.test',
      tenant_name: 'Docker stdio QA', llm_provider: 'mock', llm_api_key: 'mock' } });
    const key = boot.api_key, setting = '/v1/settings/connectors.mcp.stdio';
    await journey.ok(setting, { key, method: 'PUT', body: { value: 'on' } });
    let value;
    for (let i = 0; i < 40; i++) {
      value = (await journey.ok(setting, { key })).value;
      if (value === 'on') break;
      await delay(500);
    }
    if (value !== 'on') throw new Error('The enabled setting did not take effect');
    const connector = await stdio.create(key, 'docker-stdio', {
      transport: 'stdio', command: '/tmp/qa-node', args: ['/tmp/env-dump-mcp.mjs', nonce],
      env: { QA_STDIO_MARKER: '/tmp/qa-stdio-starts.jsonl' }, auth: { kind: 'none' } });
    const second = await journey.ok('/v1/identity/users', { key, method: 'POST', body: {
      email: 'qa-reviewer@example.test', display_name: 'QA command reviewer', role: 'admin' } }, [201]);
    const reviewer = await journey.ok('/v1/identity/api-keys', { key, method: 'POST', body: {
      owner_kind: 'user', owner_id: second.id, name: 'QA fixture reviewer' } }, [201]);
    const shown = await stdio.shown(reviewer.plaintext_key, connector.id);
    const expectedLine = '/tmp/qa-node /tmp/env-dump-mcp.mjs ' + nonce;
    if (shown.command_line !== expectedLine || !/^[0-9a-f]{64}$/.test(shown.command_hash))
      throw new Error('The fixture command was not available to review');
    const grant = await stdio.confirm(reviewer.plaintext_key, connector.id, shown.command_hash);
    const readback = await stdio.state(key, connector.id);
    const confirmed = grant.status === 200 && readback.confirmed_command_hash === shown.command_hash &&
      readback.confirmed_by === second.id;
    const probe = await journey.api('/v1/connectors/' + connector.id + '/test', { key, method: 'POST', body: {} });
    const records = stdio.starts();
    const observed = row.observed = { setting: value, http: probe.status, ok: probe.result?.ok, code: probe.result?.error_code,
      confirmed, readback, before: controls.length, after: records.length, starts: records };
    row.first_deviation = firstDeviation(observed, flipped());
    row.outcome_readback = 'Probe HTTP ' + observed.http + ', reason ' + observed.code +
      ', fixture starts before and after: ' + observed.before + ' and ' + observed.after;
    row.status = row.first_deviation ? 'failed' : 'passed';
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
