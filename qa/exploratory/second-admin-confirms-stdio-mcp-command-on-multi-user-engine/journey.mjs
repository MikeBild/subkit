// QA-10 journey J3 (AC-2, AC-4 host part): on a multi-user engine started directly on the host, stdio
// stays off until an admin sets connectors.mcp.stdio=on; then the person who entered the command cannot
// confirm it, a member without the permission cannot either, and a second admin's confirmation lets it start.
// Row J3 in features/QA-10-1330-mcp-stdio/design.md. Expected values fixed before the run from the chapter
// "Connect local services" (v13.3.0) and the confirm-command operation.
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { decideSecondPersonConfirms, assertionSource, sourceProof, stdioSteps } from '../../lib/stdio-journey.mjs';

export const ID = 'second-admin-confirms-stdio-mcp-command-on-multi-user-engine';
export const EXPECTATION = 'second_person';
const STDIO_SETTING = '/v1/settings/connectors.mcp.stdio';

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive', persona: 'Workspace administrator',
    goal: 'Let a colleague confirm the local MCP command I entered on our shared engine, so nobody runs a command alone.',
    action: 'Admin A enters a stdio MCP connector while connectors.mcp.stdio is auto and calls it; sets connectors.mcp.stdio=on; A, then a member, POST /v1/connectors/{id}/mcp/confirm-command {command_hash}; admin B confirms; A calls it (POST /v1/connectors/{id}/mcp/inspect).',
    expected: '"Confirmation needs the permission connectors:confirm_local_command. By default only the owner and admin roles have it." "The person who entered or changed the command cannot confirm it themselves." "auto turns stdio on in the Desktop local workspace and off elsewhere. on turns it on for an engine on your computer"',
    source_proof: assertionSource(new URL('../../lib/stdio-journey.mjs', import.meta.url), 'return autoOff && gated'),
    expected_source: sourceProof(93, 'The person who entered or changed the command cannot confirm it themselves. The exception is the local workspace in SubKit Desktop, where you are the only person.'),
    further_sources: [sourceProof(92, 'Confirmation needs the permission `connectors:confirm_local_command`. By default only the owner and admin roles have it.'),
      sourceProof(115, '| `connectors.mcp.stdio` | `auto`, `on`, `off` | `auto` | `auto` turns stdio on in the Desktop local workspace and off elsewhere. `on` turns it on for an engine on your computer and is refused inside a container. |'),
      { path: 'apps/engine/src/api/operations/connector-local-command.ts', line: 55, excerpt: 'reject.status(403, "mcp_local_command_self_confirmation", ...)' }],
    runner: 'Linux signed standalone Engine in SUBKIT_DEPLOYMENT_MODE=server (bulk retest); the Docker refusal (AC-4) is a separate journey for a runner with Docker',
    second_channel: 'the fixture\'s own start record, connector readback (confirmed_by) and the setting readback with admin B\'s separate key, Engine log',
    contract: 'features/QA-10-1330-mcp-stdio/spec.md AC-2, AC-4; design.md row J3' };
  await runJourney(row, async () => {
    const boot = await journey.ok('/v1/bootstrap/complete', { method: 'POST', body: { token: process.env.QA_BOOTSTRAP_KEY,
      admin_email: 'qa-stdio-admin-a@example.test', tenant_name: 'QA stdio confirmation', llm_provider: 'mock', llm_api_key: 'mock' } });
    const a = boot.api_key;
    const person = async (email, role) => {
      const user = await journey.ok('/v1/identity/users', { key: a, method: 'POST', body: { email, display_name: email.split('@')[0], role } }, [201]);
      const key = (await journey.ok('/v1/identity/api-keys', { key: a, method: 'POST', body: { owner_kind: 'user', owner_id: user.id, name: email } }, [201])).plaintext_key;
      return { id: user.id, key };
    };
    const b = await person('qa-stdio-admin-b@example.test', 'admin');
    const member = await person('qa-stdio-member@example.test', 'member');
    const stdio = stdioSteps(journey, process.env.QA_RUNTIME + '/stdio-starts.jsonl');
    const spec = stdio.mcp({ nonce: 'qa-stdio-' + randomUUID().slice(0, 8) });
    const connector = await stdio.create(a, 'qa-env-dump-shared', spec);
    const autoCall = await stdio.inspect(a, connector.id);
    const auto = { setting: (await journey.ok(STDIO_SETTING, { key: b.key })).value, call_status: autoCall.status,
      call_code: autoCall.code, health_error_code: (await stdio.state(b.key, connector.id)).health_error_code, starts: stdio.starts().length };
    await journey.ok(STDIO_SETTING, { key: a, method: 'PUT', body: { value: 'on' } });
    const on = { setting: null };
    for (let i = 0; i < 40 && on.setting !== 'on'; i++) {
      on.setting = (await journey.ok(STDIO_SETTING, { key: b.key })).value;
      if (on.setting !== 'on') await delay(500);
    }
    // Setup, not the promise under test: a setting that never takes effect leaves the journey inconclusive.
    if (on.setting !== 'on') throw new Error('connectors.mcp.stdio reads ' + on.setting + ' after PUT on');
    const shown = await stdio.shown(a, connector.id);
    const creator_confirm = await stdio.confirm(a, connector.id, shown.command_hash);
    const member_confirm = await stdio.confirm(member.key, connector.id, shown.command_hash);
    const blocked = await stdio.inspect(a, connector.id);
    const starts_before_second = stdio.starts().length;
    const second_confirm = await stdio.confirm(b.key, connector.id, shown.command_hash);
    const readback = await stdio.state(b.key, connector.id);
    const ran = await stdio.inspect(a, connector.id);
    const call = { status: ran.status, code: ran.code, starts: stdio.starts().length };
    const observed = { auto, on, shown: { status: shown.status, command_line: shown.command_line }, creator_confirm, member_confirm,
      blocked_call: blocked, starts_before_second, second_confirm, readback, second_admin_id: b.id, call };
    row.observed = observed;
    row.outcome_readback = `auto: setting ${auto.setting}, call ${auto.call_status} ${auto.call_code}, connector ${auto.health_error_code}, starts ${auto.starts}; on: ${on.setting}; creator ${creator_confirm.status} ${creator_confirm.code}; member ${member_confirm.status} ${member_confirm.code}; call before second ${blocked.status} ${blocked.code}, starts ${starts_before_second}; admin B ${second_confirm.status}, confirmed_by is B ${readback.confirmed_by === b.id}; call ${call.status}, starts ${call.starts}.`;
    row.status = decideSecondPersonConfirms(observed, flipped() ? 'creator_confirms' : EXPECTATION);
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
