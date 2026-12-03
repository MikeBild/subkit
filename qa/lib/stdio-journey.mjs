// Shared steps for QA-10 journeys (SubKit 13.3.0, MCP servers started by command, stdio):
// a stdio MCP connector that runs the synthetic fixture qa/lib/fixtures/env-dump-mcp.mjs, the
// command shown for confirmation, the confirmation, a workflow that calls the fixture's `env_dump`
// tool, and the independent channels: the process list, the fixture's own start record (marker
// file), the connector readback and the audit trail with the admin reader's separate key.
// Expected values come from the chapter "Connect local services" at the pinned commit.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

export const CHAPTER_PATH = 'apps/engine/src/http/reference/local-servers.en.md';
export const FIXTURE = fileURLToPath(new URL('./fixtures/env-dump-mcp.mjs', import.meta.url));
export const ENGINE_SECRETS = ['MASTER_KEY', 'DATABASE_URL'];
const UNKNOWN_HASH = '0'.repeat(64);

/** Blob URL of the chapter line at the pinned commit (read from the pin file, never hard-coded). */
export function chapterUrl(line) {
  const commit = JSON.parse(readFileSync(new URL('../coverage/release-pin.json', import.meta.url))).commit;
  return `https://github.com/MikeBild/subkit/blob/${commit}/${CHAPTER_PATH}#L${line}`;
}
export const sourceProof = (line, excerpt) => ({ path: CHAPTER_PATH, line, url: chapterUrl(line), excerpt });

/** PIDs of processes whose full argument list is exactly `commandLine` (`ps -eo pid=,args=` text). */
export function processesOf(psText, commandLine) {
  return psText.split('\n').map(line => line.trim().match(/^(\d+)\s+(.*)$/)).filter(m => m && m[2] === commandLine).map(m => Number(m[1]));
}

/** The `env_names` the fixture's tool returned, searched anywhere in a result (also in JSON text blocks). */
export function envNamesIn(value) {
  if (value === null || typeof value !== 'object') {
    if (typeof value !== 'string' || !value.includes('env_names')) return null;
    try { return envNamesIn(JSON.parse(value)); } catch { return null; }
  }
  if (Array.isArray(value.env_names) && value.env_names.every(n => typeof n === 'string')) return value.env_names;
  for (const child of Object.values(value)) {
    const found = envNamesIn(child);
    if (found) return found;
  }
  return null;
}

const lacksSecrets = names => Array.isArray(names) && ENGINE_SECRETS.every(s => !names.includes(s));
/** The chapter's environment: PATH and HOME plus the variables entered in the connector. */
const documentedEnv = names => lacksSecrets(names) && ['PATH', 'HOME', 'QA_STDIO_MARKER'].every(n => names.includes(n));

/** True when the audit trail holds the confirmation by `actorId` and a handshake after it. The audit
 * API does not expose the confirmation's command_hash (the Engine log does); the hash is matched through
 * the connector readback instead. */
export function auditConfirmedThenStarted(items, actorId) {
  const confirmed = items.find(i => i.action === 'connector.local_command_confirmed' && i.actor_id === actorId);
  return Boolean(confirmed) && items.some(i => i.action === 'connector.mcp_handshake_ok' && i.ts > confirmed.ts);
}

/** J1 verdict. `gated`: before the confirmation no process, no start record, the call is refused and
 * the connector shows `mcp_local_command_unconfirmed`; the shown command is the entered one; after the
 * confirmation the tool runs and neither its output nor its own start record carries an Engine secret;
 * the audit trail records the confirmation and the start. `starts_unconfirmed` is the flipped expectation. */
export function decideConfirmationGate(o, expectation = 'gated') {
  const b = o.before, a = o.after;
  const startedUnconfirmed = b.starts > 0 || b.processes.length > 0 || b.call_status === 200;
  if (expectation === 'starts_unconfirmed') return startedUnconfirmed ? 'passed' : 'failed';
  const gated = !startedUnconfirmed && b.health_error_code === 'mcp_local_command_unconfirmed' && !b.confirmed_command_hash;
  const shown = o.shown.status === 409 && o.shown.code === 'mcp_local_command_changed' && o.shown.command_line === o.expected_command_line;
  const confirmed = o.confirm.status === 200 && o.confirm.already_confirmed === false && o.confirm.command_hash === o.shown.command_hash;
  const ran = a.call_status === 200 && a.execution_status === 'succeeded' && a.starts > 0;
  const clean = documentedEnv(a.env_names) && documentedEnv(a.marker_env_names);
  const recorded = a.confirmed_command_hash === o.shown.command_hash && auditConfirmedThenStarted(o.audit, o.confirmer_id);
  return gated && shown && confirmed && ran && clean && recorded ? 'passed' : 'failed';
}

export const CHANGED_FIELDS = ['args', 'env', 'cwd', 'command'];
/** J2 verdict. `invalidated`: after each change of args, env, cwd and command the next call is refused,
 * nothing starts (start records unchanged), the old hash is refused with `mcp_local_command_changed` and
 * a new hash; only a new confirmation starts the process again. `confirmation_carried` is the flip. */
export function changeDeviation(o, expectation = 'invalidated') {
  if (o.first.confirm_status !== 200 || o.first.call_status !== 200 || o.first.starts < 1)
    return 'The initial confirmed command did not start';
  if (expectation === 'confirmation_carried')
    return o.changes.some(c => c.call_status === 200 || c.starts_after > c.starts_before)
      ? null : 'Flipped expectation required the edited command to start without confirmation';
  let hash = o.first.hash, starts = o.first.starts;
  for (const field of CHANGED_FIELDS) {
    const c = o.changes.find(edit => edit.field === field);
    if (!c || c.previous_hash !== hash || c.starts_before !== starts)
      return field + ': missing runnable baseline for this edit';
    if (c.call_status === 200 || c.starts_after !== starts || c.readback.confirmed_command_hash ||
        c.readback.health_error_code !== 'mcp_local_command_unconfirmed')
      return field + ': the changed command was not blocked as unconfirmed';
    const changed = c.old_hash_confirm;
    if (changed.status !== 409 || changed.code !== 'mcp_local_command_changed' ||
        !/^[0-9a-f]{64}$/.test(changed.command_hash ?? '') || changed.command_hash === hash)
      return field + ': the immediately preceding hash was not refused with a new hash';
    const again = c.reconfirm;
    if (!again || again.status !== 200 || again.already_confirmed !== false ||
        again.readback_hash !== changed.command_hash || again.call_status !== 200 || again.starts <= starts)
      return field + ': the newly confirmed command did not run';
    hash = changed.command_hash;
    starts = again.starts;
  }
  return null;
}

/** J3 verdict (multi-user engine). `second_person`: with `connectors.mcp.stdio` at its default `auto`
 * the server engine starts nothing and names `mcp_stdio_disabled`; after `on`, the creator's own
 * confirmation is refused with 403 `mcp_local_command_self_confirmation`, a member without the permission
 * gets 403, nothing starts; a second admin confirms (readback `confirmed_by` is that admin) and the call
 * starts the process. `creator_confirms` is the flipped expectation. */
export function decideSecondPersonConfirms(o, expectation = 'second_person') {
  const creatorRefused = o.creator_confirm.status === 403 && o.creator_confirm.code === 'mcp_local_command_self_confirmation';
  if (expectation === 'creator_confirms') return o.creator_confirm.status === 200 ? 'passed' : 'failed';
  const autoOff = o.auto.call_status !== 200 && o.auto.starts === 0 &&
    [o.auto.call_code, o.auto.health_error_code].includes('mcp_stdio_disabled');
  const gated = creatorRefused && o.member_confirm.status === 403 && o.starts_before_second === 0;
  const confirmed = o.second_confirm.status === 200 && o.second_confirm.already_confirmed === false &&
    o.readback.confirmed_by === o.second_admin_id;
  const ran = o.on.setting === 'on' && o.call.status === 200 && o.call.starts > 0;
  return autoOff && gated && confirmed && ran ? 'passed' : 'failed';
}

/** J5 verdict (AC-6). `restarted`: the process that served the first call is alive after it, gone after
 * the idle time; the next call succeeds on a new process (new start record, new pid) while the connector
 * still holds the same confirmed hash and the audit trail has exactly one confirmation.
 * `needs_reconfirm` is the flipped expectation (the second call does not run). */
export function decideIdleRestart(o, expectation = 'restarted') {
  const ok = c => c.call_status === 200 && c.execution_status === 'succeeded';
  const firstAlive = ok(o.first) && o.first.alive_after_call.includes(o.first.pid);
  if (expectation === 'needs_reconfirm') return firstAlive && !ok(o.second) ? 'passed' : 'failed';
  const stopped = o.idle.alive.length === 0;
  const restarted = ok(o.second) && o.second.starts === o.first.starts + 1 && o.second.pid !== o.first.pid;
  const kept = o.readback.confirmed_command_hash === o.hash && o.confirmations === 1;
  return firstAlive && stopped && restarted && kept ? 'passed' : 'failed';
}

/** True when a command line shown in the Cockpit names the full command (chapter line 94): it ends with the
 * Engine's own program and arguments (`command_line` of the 409 readback), names every environment variable
 * as `NAME=` without showing a value, and names the working folder. */
export function showsFullCommand(line, engineLine, env, cwd) {
  if (typeof line !== 'string' || typeof engineLine !== 'string' || !engineLine) return false;
  const tokens = line.split(/\s+/);
  const names = Object.keys(env).every(n => tokens.some(t => t.startsWith(n + '=')));
  const noValues = Object.values(env).every(v => !line.includes(v));
  return (line === engineLine || line.endsWith(' ' + engineLine)) && names && noValues && (!cwd || line.includes(cwd));
}

/** J6a verdict (AC-7, Cockpit). `exact`: the connector page's banner and the approval dialog show the full
 * command (program, args, env names, folder); while the dialog is open nothing runs; after Allow the
 * dialog closes, the connector holds the Engine's hash, the process starts and the audit trail records the
 * confirmation by that person before the handshake. `starts_on_open` is the flipped expectation. */
export function decideCockpitDialog(o, expectation = 'exact') {
  const startedEarly = o.dialog.starts > 0 || o.dialog.processes.length > 0 || o.before_allow.starts > 0;
  if (expectation === 'starts_on_open') return startedEarly ? 'passed' : 'failed';
  const engine = o.shown.status === 409 && o.shown.code === 'mcp_local_command_changed' ? o.shown.command_line : null;
  const shown = [o.banner.line, o.dialog.line].every(line => showsFullCommand(line, engine, o.env, o.cwd));
  const confirmed = o.after.dialog_closed === true && o.after.confirmed_command_hash === o.shown.command_hash &&
    o.after.starts > 0 && auditConfirmedThenStarted(o.audit, o.confirmer_id);
  return shown && !startedEarly && confirmed ? 'passed' : 'failed';
}

/** I/O steps on a journey from qa/lib/product-journey.mjs createJourney(). */
export function stdioSteps(journey, marker) {
  const { api, ok } = journey;
  const mcp = ({ nonce, env = {}, cwd, command = process.execPath }) => ({ transport: 'stdio', command, args: [FIXTURE, nonce],
    env: { QA_STDIO_MARKER: marker, ...env }, auth: { kind: 'none' }, ...(cwd ? { cwd } : {}) });
  const commandLine = spec => [spec.command, ...spec.args].join(' ');
  const starts = () => existsSync(marker) ? readFileSync(marker, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  const processes = line => processesOf(execFileSync('ps', ['-eo', 'pid=,args=']).toString(), line);
  async function create(key, slug, spec) {
    return ok('/v1/connectors', { key, method: 'POST', body: { slug, name: slug, driver: 'mcp', auth_type: 'none', environment: 'dev',
      config: { mcp: spec } } }, [201]);
  }
  async function update(key, id, spec) {
    return ok('/v1/connectors/' + id, { key, method: 'PATCH', body: { config: { mcp: spec } } });
  }
  /** What the confirmation dialog shows: the Engine's current command (the Cockpit's own fallback,
   * a confirmation against an unknown hash answers 409 with `details.command`). */
  async function shown(key, id) {
    const { status, result } = await api('/v1/connectors/' + id + '/mcp/confirm-command', { key, method: 'POST', body: { command_hash: UNKNOWN_HASH } });
    return { status, code: result?.code ?? null, ...(result?.details?.command ?? {}) };
  }
  async function confirm(key, id, hash) {
    const { status, result } = await api('/v1/connectors/' + id + '/mcp/confirm-command', { key, method: 'POST', body: { command_hash: hash } });
    return { status, code: result?.code ?? null, already_confirmed: result?.already_confirmed ?? null,
      command_hash: result?.command?.command_hash ?? result?.details?.command?.command_hash ?? null };
  }
  async function state(reader, id) {
    const c = await ok('/v1/connectors/' + id, { key: reader });
    return { health_error_code: c.health_error_code ?? null, confirmed_command_hash: c.config?.mcp?.confirmed_command_hash ?? null,
      confirmed_by: c.config?.mcp?.confirmed_by ?? null };
  }
  async function inspect(key, id) {
    const { status, result } = await api('/v1/connectors/' + id + '/mcp/inspect', { key, method: 'POST' });
    return { status, code: result?.code ?? null,
      descriptor: result?.tools?.find(t => t.name === 'env_dump')?.boundary_descriptor ?? null };
  }
  /** A saved workflow whose one step calls the fixture's `env_dump` tool, approved by the owner's session. */
  async function envDumpWorkflow(key, connectorId, slug, descriptor) {
    const draft = await ok('/v1/workflows/drafts', { key, method: 'POST', body: { definition: { name: slug, slug,
      steps: [{ id: 'dump', kind: 'request', protocol: 'mcp', connector_id: connectorId, mcp: { operation: 'call_tool', tool: 'env_dump', arguments: {},
        boundary: { effect: 'read', variables: {}, max_calls: 1, descriptor } } }] } } }, [201]);
    await journey.activate(key, draft, 'dev');
    return draft.workflow_id;
  }
  async function callEnvDump(key, workflowId) {
    const started = await api('/v1/executions', { key, method: 'POST', headers: { 'x-subkit-environment': 'dev' },
      body: { source: 'saved', workflow_id: workflowId, async: false, input: {} } });
    const id = started.result?.execution_id ?? null;
    if (!id) return { call_status: started.status, code: started.result?.code ?? null, execution_status: null, env_names: null };
    journey.report.executions.push(id);
    let execution = null;
    for (let i = 0; i < 40; i++) {
      execution = (await api('/v1/executions/' + id, { key })).result;
      if (!['queued', 'pending', 'running'].includes(execution?.status)) break;
      await delay(500);
    }
    const steps = (await api('/v1/executions/' + id + '/steps', { key })).result;
    return { call_status: started.status, execution_id: id, execution_status: execution?.status ?? null,
      step_error: steps?.items?.[0]?.error?.code ?? null, env_names: envNamesIn(steps) };
  }
  async function audit(reader, id) {
    const { items } = await ok('/v1/audit-log?resource_type=connector&resource_id=' + id + '&limit=100', { key: reader });
    return items.filter(i => i.resource_id === id).map(i => ({ ts: i.ts, action: i.action, actor_id: i.actor_id }));
  }
  return { mcp, commandLine, starts, processes, create, update, shown, confirm, state, inspect, envDumpWorkflow, callEnvDump, audit };
}

/** Link the run to the committed harness line that checks its independent readback. */
export function assertionSource(moduleUrl, excerpt, results = process.env.QA_RESULTS) {
  const absolute = fileURLToPath(moduleUrl);
  const path = relative(fileURLToPath(new URL('../../', import.meta.url)), absolute);
  const line = readFileSync(absolute, 'utf8').split('\n').findIndex(s => s.trimStart().startsWith(excerpt)) + 1;
  const commit = readFileSync(results + '/qa-commit.txt', 'utf8').trim();
  if (!line || !/^[0-9a-f]{40}$/.test(commit)) throw new Error('Missing committed assertion source');
  return { path, line, excerpt, url: 'https://github.com/MikeBild/subkit-qa/blob/' + commit + '/' + path + '#L' + line };
}
