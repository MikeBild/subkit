// QA-9 journey J4 (success, AC-1 S3, SFTP and PostgreSQL): a self-hosted operator connects an
// S3-compatible bucket on [::1], an SFTP folder on 127.0.0.2 and a PostgreSQL database on localhost,
// all running on the same computer. Each connection check succeeds and each service's own log shows
// that the engine reached it with this run's bucket, folder or database.
// Row J4 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { connectorSteps, now, operatorEvidence, probeReached, sourceUrl, startLoopbackService, verdictOf, windowOf, within } from '../../lib/local-connectors.mjs';
import { s3Handler, startPostgresService, startSftpService } from '../../lib/local-data-services.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'operator-reaches-local-s3-sftp-and-postgres';
export const evidence = results => operatorEvidence(ID, sourceUrl(12), results);
export const EXPECTATION = 'reached';
export const LEGS = ['s3', 'sftp', 'postgres'];

const probeOk = leg => leg.probe?.status === 200 && leg.probe.body?.ok === true;
/** What each service must have seen from this run (its own log, not the engine's answer). */
/** Evaluated on the probe's own window: the service's complete log while the probe ran. */
const SEEN = {
  s3: (leg, hits) => hits.every(h => (h.path === `/${leg.bucket}` || String(h.path).startsWith(`/${leg.bucket}/`)) && h.sigv4_access_key === leg.access_key_id),
  sftp: (leg, hits) => hits.some(h => h.event === 'auth' && h.accepted && h.username === leg.username) &&
    hits.some(h => h.event === 'sftp' && (h.path === leg.folder || String(h.path).startsWith(leg.folder + '/'))),
  postgres: (leg, hits) => hits.some(h => h.event === 'startup' && h.database === leg.database && h.user === leg.user) &&
    hits.some(h => h.event === 'query'),
};
/** The connection check counts only with the service's own log entries inside the probe's window. */
const reached = (name, leg) => probeReached(probeOk(leg), windowOf(leg, 'probe_hits'), hits => SEEN[name](leg, hits));
const blocked = leg => leg.probe?.body?.ok !== true && leg.hits.length === 0;

/** Pure verdict. `reached`: for S3, SFTP and PostgreSQL the connection check answers `ok: true` and
 * the service logged this run's request (S3: the run's bucket signed with the run's access key; SFTP:
 * the run's user signed in and an operation on the run's folder; PostgreSQL: a connection to the
 * run's database as the run's user and a statement), each inside the probe's own window; a receipt
 * without probe windows is inconclusive. `blocked`: no service saw a request. */
export function decide(o, expectation = EXPECTATION) {
  if (!LEGS.every(name => o[name] && Array.isArray(o[name].hits))) return 'failed';
  // Source proof for the run receipt.
  return verdictOf(...LEGS.map(name => expectation === 'reached' ? reached(name, o[name]) : blocked(o[name])));
}

const legSummary = (name, leg) => `${name}: probe HTTP ${leg.probe?.status ?? leg.create?.status} ok=${leg.probe?.body?.ok}` +
  (leg.probe?.body?.detail ? ` (${String(leg.probe.body.detail).slice(0, 160)})` : '') +
  (leg.create?.status && leg.create.status !== 201 ? ` create HTTP ${leg.create.status} ${leg.create.code}` : '') +
  `; service log ${leg.hits.map(h => h.event ? `${h.event}${h.op ? ' ' + h.op : ''}` : `${h.method} ${h.path}${h.query ?? ''}`).slice(0, 8).join(', ') || 'empty'}`;

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; synthetic loopback S3, SFTP and PostgreSQL services on the same host';
  const row = { id: ID, status: 'inconclusive',
    ...evidence(),
    goal: 'Connect an S3-compatible bucket, an SFTP folder and a PostgreSQL database that run on the same computer and check each connection.',
    action: 'POST /v1/connectors driver s3 (base_url http://[::1]:<port>, config.bucket, force_path_style, aws_sigv4 credential), driver sftp (base_url sftp://127.0.0.2:<port>/qa/<marker>, config.host_key_sha256, basic credential), driver postgres (auth_type none, dsn postgres://<user>@localhost:<port>/<database>); POST /v1/connectors/{id}/test for each. The services log what they receive.',
    expected: '"Every connector type can use one: HTTP, GraphQL, S3, SFTP, PostgreSQL and MCP." Local hosts: "localhost", "every other address that starts with 127.", "[::1]". Default "connectors.local_servers | allow".',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-1; design.md row J4' };
  const services = [];
  await runJourney(row, async () => {
    const at = now();
    const marker = randomUUID().slice(0, 12);
    const s3 = { bucket: 'qa-' + marker, access_key_id: 'QALOCAL' + randomBytes(6).toString('hex').toUpperCase(), listen: '::1' };
    const s3Secret = randomBytes(20).toString('hex');
    const s3Service = await startLoopbackService('::1', s3Handler({ bucket: s3.bucket, accessKeyId: s3.access_key_id,
      objects: { [`${marker}/hello.txt`]: 'hello from the QA local bucket ' + marker } }));
    const sftp = { username: 'qa-' + marker.slice(0, 8), folder: `/qa/${marker}`, listen: '127.0.0.2' };
    const sftpPassword = randomBytes(12).toString('hex');
    const sftpService = await startSftpService('127.0.0.2', { username: sftp.username, password: sftpPassword,
      files: { [`/qa/${marker}/hello.txt`]: 'hello from the QA local SFTP folder ' + marker } });
    const pg = { user: 'qa_' + marker.slice(0, 8), database: 'qa_' + marker.replaceAll('-', '_'), listen: '127.0.0.1' };
    const pgService = await startPostgresService('127.0.0.1', { answer: 'qa-local-postgres ' + marker });
    services.push(s3Service, sftpService, pgService);

    const { key } = await journey.owner();
    const steps = connectorSteps(journey);
    const create = async body => {
      const { status, result } = await journey.api('/v1/connectors', { key, method: 'POST', body });
      return { status, code: result?.code ?? null, message: result?.message ?? null, connector: status === 201 ? result : null };
    };
    const credential = async (id, body) => (await journey.api(`/v1/connectors/${id}/credentials`, { key, method: 'POST', body })).status;
    const finishLeg = async (leg, log, created, credentialBody) => {
      leg.create = { status: created.status, code: created.code, message: created.message };
      leg.connector_id = created.connector?.id ?? null;
      if (!leg.connector_id) return;
      if (credentialBody) leg.credential_status = await credential(leg.connector_id, credentialBody);
      const probe = await within(log, () => steps.probe(key, leg.connector_id));
      leg.probe = probe.result;
      leg.probe_hits = probe.hits;
    };

    s3.base_url = `http://[::1]:${s3Service.port}`;
    await finishLeg(s3, s3Service.requests, await create({ name: 'QA local S3 bucket', slug: 'qa-local-s3-' + marker, driver: 's3', auth_type: 'aws_sigv4',
      environment: 'dev', base_url: s3.base_url, config: { region: 'us-east-1', endpoint: s3.base_url, bucket: s3.bucket, force_path_style: true } }),
    { mode: 'aws_sigv4', access_key_id: s3.access_key_id, secret_access_key: s3Secret });

    sftp.base_url = `sftp://127.0.0.2:${sftpService.port}${sftp.folder}`;
    sftp.host_key_sha256 = sftpService.hostKeyFingerprint;
    await finishLeg(sftp, sftpService.log, await create({ name: 'QA local SFTP folder', slug: 'qa-local-sftp-' + marker, driver: 'sftp', auth_type: 'basic',
      environment: 'dev', base_url: sftp.base_url, config: { host_key_sha256: sftp.host_key_sha256 } }),
    { mode: 'basic', username: sftp.username, password: sftpPassword });

    pg.dsn_host = 'localhost';
    await finishLeg(pg, pgService.log, await create({ name: 'QA local PostgreSQL', slug: 'qa-local-pg-' + marker, driver: 'postgres', auth_type: 'none',
      environment: 'dev', dsn: `postgres://${pg.user}@localhost:${pgService.port}/${pg.database}?sslmode=disable` }));

    s3.hits = s3Service.requests;
    sftp.hits = sftpService.log;
    pg.hits = pgService.log;
    const observed = { at, marker, s3, sftp, postgres: pg };
    row.observed = observed;
    row.outcome_readback = LEGS.map(name => legSummary(name, observed[name])).join('. ') + '.';
    row.status = decide(observed, flipped() ? 'blocked' : EXPECTATION);
  });
  await Promise.all(services.map(s => s.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
