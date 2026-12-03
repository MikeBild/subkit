// QA-10 journey J5 (AC-6): a confirmed stdio MCP server that sat idle is stopped, and the next call starts
// it again without asking for a new confirmation. The journey sets the runtime setting
// connectors.mcp.stdio_limits.idle_timeout_ms to its minimum 10000 (default 300000). Row J5 in features/QA-10-1330-mcp-stdio/design.md.
// Expected values fixed before the run from the chapter "Connect local services" (v13.3.0).
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { decideIdleRestart, assertionSource, sourceProof, stdioSteps } from '../../lib/stdio-journey.mjs';

export const ID = 'stdio-mcp-server-restarts-after-idle-with-confirmation-kept';
export const EXPECTATION = 'restarted';
const IDLE_TIMEOUT_MS = 10000;
const IDLE_SETTING = '/v1/settings/connectors.mcp.stdio_limits.idle_timeout_ms';

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive', persona: 'Desktop user',
    goal: 'Use my confirmed local MCP server again after a pause without confirming it a second time.',
    action: 'Confirm a stdio MCP connector, run a saved workflow that calls its env_dump tool, wait past the idle time (PUT /v1/settings/connectors.mcp.stdio_limits.idle_timeout_ms 10000, its minimum), run the workflow again.',
    expected: '"SubKit starts a program on first use and stops it after a period without requests." The confirmation is removed only by "Every change to command, arguments, environment or working folder", so a restart after idle needs none.',
    source_proof: assertionSource(new URL('../../lib/stdio-journey.mjs', import.meta.url), 'return firstAlive && stopped'),
    expected_source: sourceProof(108, 'SubKit starts a program on first use and stops it after a period without requests. If it crashes, SubKit restarts it with a growing delay.'),
    further_sources: [sourceProof(96, 'Every change to command, arguments, environment or working folder removes the confirmation. SubKit then asks again.'),
      sourceProof(116, '| `connectors.mcp.stdio_limits` | see “Settings” | | Startup timeout, idle time, maximum number of processes and the size of the kept error output. |')],
    runner: 'Linux signed standalone Engine in SUBKIT_DEPLOYMENT_MODE=local_workspace (bulk retest)',
    second_channel: 'process list (ps), the fixture\'s own start records (pids), connector readback and audit trail with the admin reader\'s key, Engine log',
    contract: 'features/QA-10-1330-mcp-stdio/spec.md AC-6; design.md row J5' };
  await runJourney(row, async () => {
    const { key, reader } = await journey.owner();
    const stdio = stdioSteps(journey, process.env.QA_RUNTIME + '/stdio-starts.jsonl');
    await journey.ok(IDLE_SETTING, { key, method: 'PUT', body: { value: IDLE_TIMEOUT_MS } });
    let idleSetting = null;
    for (let i = 0; i < 40 && idleSetting !== IDLE_TIMEOUT_MS; i++) {
      idleSetting = (await journey.ok(IDLE_SETTING, { key: reader })).value;
      if (idleSetting !== IDLE_TIMEOUT_MS) await delay(500);
    }
    // Setup, not the promise under test: a setting that never takes effect leaves the journey inconclusive.
    if (idleSetting !== IDLE_TIMEOUT_MS) throw new Error('idle_timeout_ms reads ' + idleSetting + ' after PUT ' + IDLE_TIMEOUT_MS);
    const spec = stdio.mcp({ nonce: 'qa-stdio-' + randomUUID().slice(0, 8) });
    const line = stdio.commandLine(spec);
    const connector = await stdio.create(key, 'qa-env-dump-idle', spec);
    const shown = await stdio.shown(key, connector.id);
    await stdio.confirm(key, connector.id, shown.command_hash);
    const tools = await stdio.inspect(key, connector.id);
    const workflow = await stdio.envDumpWorkflow(key, connector.id, 'qa-env-dump-idle-run', tools.descriptor);
    const run1 = await stdio.callEnvDump(key, workflow);
    const first = { call_status: run1.call_status, execution_status: run1.execution_status, starts: stdio.starts().length,
      pid: stdio.starts().at(-1)?.pid ?? null, alive_after_call: stdio.processes(line) };
    const began = Date.now();
    let alive = stdio.processes(line);
    while (alive.length > 0 && Date.now() - began < IDLE_TIMEOUT_MS * 5) {
      await delay(500);
      alive = stdio.processes(line);
    }
    const idle = { alive, waited_ms: Date.now() - began };
    const run2 = await stdio.callEnvDump(key, workflow);
    const second = { call_status: run2.call_status, execution_status: run2.execution_status, step_error: run2.step_error,
      starts: stdio.starts().length, pid: stdio.starts().at(-1)?.pid ?? null };
    const readback = await stdio.state(reader, connector.id);
    const confirmations = (await stdio.audit(reader, connector.id)).filter(a => a.action === 'connector.local_command_confirmed').length;
    const observed = { idle_timeout_ms: idleSetting, hash: shown.command_hash, first, idle, second, readback, confirmations };
    row.observed = observed;
    row.outcome_readback = `idle_timeout_ms ${idleSetting}; first run ${first.call_status} ${first.execution_status}, pid ${first.pid} alive ${first.alive_after_call.includes(first.pid)}; after ${idle.waited_ms} ms ${idle.alive.length} processes; second run ${second.call_status} ${second.execution_status} ${second.step_error ?? ''}, starts ${second.starts}, pid ${second.pid}; confirmed hash kept ${readback.confirmed_command_hash === shown.command_hash}; confirmations ${confirmations}.`;
    row.status = decideIdleRestart(observed, flipped() ? 'needs_reconfirm' : EXPECTATION);
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
