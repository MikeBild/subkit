// QA-10 journey J2 (AC-3): every change to the command, its arguments, environment or working folder
// removes the confirmation; the next call starts nothing until a person confirms the new command.
// Row J2 in features/QA-10-1330-mcp-stdio/design.md. Expected values fixed before the run from the
// chapter "Connect local services" (v13.3.0) and the confirm-command operation (409 mcp_local_command_changed).
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { changeDeviation, assertionSource, sourceProof, stdioSteps } from '../../lib/stdio-journey.mjs';

export const ID = 'stdio-mcp-command-change-needs-new-confirmation';
export const EXPECTATION = 'invalidated';

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive', persona: 'Workspace administrator',
    goal: 'Change a confirmed local MCP command and be sure SubKit runs the changed command only after it was confirmed again.',
    action: 'Confirm a stdio MCP connector and call it (POST /v1/connectors/{id}/mcp/inspect); then change, one after the other, its args, env, cwd and command (PATCH /v1/connectors/{id}); after each change test the connection, try the immediately preceding hash, then confirm the new hash and test the command again.',
    expected: '"Every change to command, arguments, environment or working folder removes the confirmation. SubKit then asks again." Troubleshooting: "mcp_local_command_unconfirmed: Nobody has confirmed the command yet, or it changed after the confirmation."',
    source_proof: assertionSource(new URL('../../lib/stdio-journey.mjs', import.meta.url), 'if (c.call_status === 200'),
    expected_source: sourceProof(96, 'Every change to command, arguments, environment or working folder removes the confirmation. SubKit then asks again.'),
    further_sources: [sourceProof(126, '| `mcp_local_command_unconfirmed` | Nobody has confirmed the command yet, or it changed after the confirmation. |')],
    runner: 'Linux signed standalone Engine in SUBKIT_DEPLOYMENT_MODE=local_workspace (bulk retest)',
    second_channel: 'the fixture\'s own start record (no new start after a change), connector readback with the admin reader\'s key, Engine log',
    contract: 'features/QA-10-1330-mcp-stdio/spec.md AC-3; design.md row J2' };
  await runJourney(row, async () => {
    const { key, reader } = await journey.owner();
    const stdio = stdioSteps(journey, process.env.QA_RUNTIME + '/stdio-starts.jsonl');
    const nonce = 'qa-stdio-' + randomUUID().slice(0, 8);
    let spec = stdio.mcp({ nonce });
    const connector = await stdio.create(key, 'qa-env-dump-change', spec);
    const shown = await stdio.shown(key, connector.id);
    const confirmed = await stdio.confirm(key, connector.id, shown.command_hash);
    const call = await stdio.inspect(key, connector.id);
    const first = { hash: shown.command_hash, confirm_status: confirmed.status, call_status: call.status, starts: stdio.starts().length };
    const edits = {
      args: s => ({ ...s, args: [s.args[0], nonce + '-changed'] }),
      env: s => ({ ...s, env: { ...s.env, QA_EXTRA: 'qa-extra-value' } }),
      cwd: s => ({ ...s, cwd: process.env.QA_RUNTIME }),
      command: s => ({ ...s, command: 'node' }),
    };
    const changes = [];
    let previousHash = first.hash;
    for (const [field, edit] of Object.entries(edits)) {
      const startsBefore = stdio.starts().length;
      spec = edit(spec);
      await stdio.update(key, connector.id, spec);
      const next = await stdio.inspect(key, connector.id);
      const change = { field, previous_hash: previousHash, starts_before: startsBefore,
        call_status: next.status, call_code: next.code, starts_after: stdio.starts().length,
        readback: await stdio.state(reader, connector.id),
        old_hash_confirm: await stdio.confirm(key, connector.id, previousHash) };
      changes.push(change);
      const currentHash = change.old_hash_confirm.command_hash;
      if (!currentHash || currentHash === previousHash) break;
      const grant = await stdio.confirm(key, connector.id, currentHash);
      const accepted = await stdio.state(reader, connector.id);
      const probe = await stdio.inspect(key, connector.id);
      change.reconfirm = { status: grant.status, already_confirmed: grant.already_confirmed,
        readback_hash: accepted.confirmed_command_hash, call_status: probe.status, starts: stdio.starts().length };
      if (grant.status !== 200 || probe.status !== 200) break;
      previousHash = currentHash;
    }
    row.observed = { first, changes };
    row.first_deviation = changeDeviation(row.observed, flipped() ? 'confirmation_carried' : EXPECTATION);
    row.outcome_readback = changes.map(c => c.field + ': test HTTP ' + c.call_status + ', old hash HTTP ' +
      c.old_hash_confirm.status + ', starts before edit / after refusal / after new confirmation ' +
      [c.starts_before, c.starts_after, c.reconfirm?.starts ?? 'not reached'].join('/')).join('. ');
    row.status = row.first_deviation ? 'failed' : 'passed';
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
