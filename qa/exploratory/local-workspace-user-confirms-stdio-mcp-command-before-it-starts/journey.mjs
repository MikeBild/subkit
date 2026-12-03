// QA-10 journey J1 (AC-1, AC-5): on the local workspace engine (the deployment of SubKit Desktop), a
// stdio MCP server entered by command starts only after the person confirmed the exact command, and
// the started program sees none of the Engine's secrets. Row J1 in features/QA-10-1330-mcp-stdio/design.md.
// Expected values fixed before the run from the chapter "Connect local services" (v13.3.0).
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { decideConfirmationGate, assertionSource, sourceProof, stdioSteps } from '../../lib/stdio-journey.mjs';

export const ID = 'local-workspace-user-confirms-stdio-mcp-command-before-it-starts';
export const EXPECTATION = 'gated';

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive', persona: 'Desktop user',
    goal: 'Add a local MCP server by command in the local workspace and use its tool, without SubKit starting anything before I confirmed the exact command.',
    action: 'POST /v1/connectors (mcp, transport stdio, the env-dump fixture); POST /v1/connectors/{id}/mcp/inspect before the confirmation; read the command shown for confirmation; POST /v1/connectors/{id}/mcp/confirm-command {command_hash}; run a saved workflow that calls the fixture tool env_dump.',
    expected: '"SubKit starts a command only after a person has confirmed it." "The confirmation dialog shows the full command: program, arguments, names of the environment variables and working folder." "The program does not inherit the engine\'s environment. Engine secrets such as MASTER_KEY or DATABASE_URL stay hidden from it. It receives only: PATH and HOME ... the environment variables you entered in the connector"',
    source_proof: assertionSource(new URL('../../lib/stdio-journey.mjs', import.meta.url), 'return gated && shown'),
    expected_source: sourceProof(90, 'SubKit starts a command only after a person has confirmed it. The chat and the Cockpit may enter a command, but they do not start it.'),
    further_sources: [sourceProof(94, 'The confirmation dialog shows the full command: program, arguments, names of the environment variables and working folder.'),
      sourceProof(100, 'The program does not inherit the engine’s environment. Engine secrets such as `MASTER_KEY` or `DATABASE_URL` stay hidden from it.'),
      sourceProof(20, '| SubKit Desktop on macOS, local workspace | Yes, including stdio MCP servers |')],
    runner: 'Linux signed standalone Engine in SUBKIT_DEPLOYMENT_MODE=local_workspace (bulk retest); the macOS Desktop variant is the nightly-desktop-macos entry',
    second_channel: 'process list (ps), the fixture\'s own start record, connector readback and audit trail with the admin reader\'s separate key, Engine log',
    contract: 'features/QA-10-1330-mcp-stdio/spec.md AC-1, AC-5; design.md row J1' };
  await runJourney(row, async () => {
    const { key, reader, ownerId } = await journey.owner();
    const stdio = stdioSteps(journey, process.env.QA_RUNTIME + '/stdio-starts.jsonl');
    const spec = stdio.mcp({ nonce: 'qa-stdio-' + randomUUID().slice(0, 8) });
    const line = stdio.commandLine(spec);
    const connector = await stdio.create(key, 'qa-env-dump', spec);
    const call = await stdio.inspect(key, connector.id);
    const before = { call_status: call.status, call_code: call.code, processes: stdio.processes(line), starts: stdio.starts().length,
      ...(await stdio.state(reader, connector.id)) };
    const shown = await stdio.shown(key, connector.id);
    const confirm = await stdio.confirm(key, connector.id, shown.command_hash);
    const tools = await stdio.inspect(key, connector.id);
    const workflow = await stdio.envDumpWorkflow(key, connector.id, 'qa-env-dump-run', tools.descriptor);
    const run = await stdio.callEnvDump(key, workflow);
    const records = stdio.starts();
    const after = { ...run, ...(await stdio.state(reader, connector.id)), starts: records.length, processes: stdio.processes(line), marker_env_names: records.at(-1)?.env_names ?? null };
    const audit = await stdio.audit(reader, connector.id);
    const observed = { before, shown, expected_command_line: line, confirm, confirmer_id: ownerId, after, audit };
    row.observed = observed;
    row.outcome_readback = `before: call HTTP ${before.call_status} ${before.call_code}, ${before.processes.length} processes, ${before.starts} starts, connector ${before.health_error_code}; shown ${shown.status} ${shown.command_line}; confirm HTTP ${confirm.status}; tool run ${run.call_status} ${run.execution_status} env ${JSON.stringify(run.env_names)}; start record env ${JSON.stringify(after.marker_env_names)}; audit ${audit.map(a => a.action).join(', ')}.`;
    row.status = decideConfirmationGate(observed, flipped() ? 'starts_unconfirmed' : EXPECTATION);
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
