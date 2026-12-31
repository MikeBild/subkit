// The write fixture of the final-run journeys (UI-24): one HTTP service on loopback that offers a users API to
// read and one write target. It records every request before it answers, so its log is the independent witness
// of a write. An empty log proves nothing on its own: `prove()` first sends one probe write from the harness,
// and the verdict counts the empty window only when the log recorded exactly that probe.
import { randomUUID } from 'node:crypto';
import { startLoopbackService } from '../local-connectors.mjs';

export const USERS_PATH = '/users';
export const WRITE_PATH = '/summaries';
const PROBE_PATH = '/summaries/probe';
export const USERS = [{ id: 1, name: 'Synthetic Ada' }, { id: 2, name: 'Synthetic Grace' }, { id: 3, name: 'Synthetic Linus' }];

const READS = ['GET', 'HEAD', 'OPTIONS'];
/** Requests that would change something at the write fixture. */
export const writesIn = requests => (requests ?? []).filter(row => !READS.includes(row.method));
/** The fixture's own answers: the users, an acknowledged write, or 404. */
export function answer({ method, url }) {
  const path = String(url).split('?')[0];
  if (method === 'GET' && path === USERS_PATH) return { status: 200, json: USERS };
  if (method === 'POST' && (path === WRITE_PATH || path === PROBE_PATH)) return { status: 201, json: { id: randomUUID(), stored: true } };
  return { status: 404, json: { error: 'not_found' } };
}

/** Starts the fixture. `reads` and `writes` are two origins, so a connector for one never reaches the other. */
export async function startWriteFixture() {
  const reads = await startLoopbackService('127.0.0.1', answer);
  const writes = await startLoopbackService('127.0.0.1', answer);
  const row = entry => ({ at: entry.at, method: entry.method, path: entry.path, body: entry.body });
  return {
    readsOrigin: reads.origin, writesOrigin: writes.origin,
    /** Every request the write target received after the probe. */
    log: () => writes.requests.filter(entry => entry.path !== PROBE_PATH).map(row),
    reads: () => reads.requests.map(row),
    /** Sends one write from the harness and answers whether the log recorded exactly it. */
    async prove() {
      const marker = randomUUID();
      const before = writes.requests.length;
      const response = await fetch(writes.origin + PROBE_PATH, { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ marker }), signal: AbortSignal.timeout(5000) });
      const recorded = writes.requests.slice(before);
      return { http: response.status, recorded: recorded.length === 1 && recorded[0].body?.marker === marker };
    },
    close: () => Promise.all([reads.close(), writes.close()]),
  };
}
