import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const workflows = '/v1/workflows';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function fixture(slug, marker = 'initial') {
  return { slug, name: slug, steps: [{ id: 'marker', kind: 'transform', language: 'javascript',
    expression: 'return { marker: ' + JSON.stringify(marker) + ' };' }] };
}

export async function runRound({ actor, reader, page, root, http, cli, check, captured }) {
  await page.goto('about:blank');
  await delay(80);

  await check('cli-reserve-fixed-workflow-id-for-admin',
    'apps/engine/src/http/reference/onboard-an-app.en.md:116-125; apps/engine/src/api/operations/workflow-authoring.ts:45-51,91-95',
    'A member can create an ordinary workflow but receives 403 forbidden for a chosen ID. The rejected ID and slug remain unused. An administrator can then create exactly that ID.',
    async (row, observed) => {
      const fixed = randomUUID();
      const slug = 'qa27-fixed-application-workflow';
      const body = { ...fixture(slug), id: fixed };
      writeFileSync('fixed.json', JSON.stringify(body));
      writeFileSync('ordinary.json', JSON.stringify(fixture('qa27-ordinary-member-workflow')));
      const start = Date.now();
      const rejected = await cli(row, ['workflows', 'create', '--file', 'fixed.json', '--skip-checks', '--json'], reader);
      const gone = await fetch(root + workflows + '/' + fixed, { headers: { authorization: 'Bearer ' + actor } });
      await gone.text();
      const catalog = await http(workflows + '?q=' + slug, 200, { key: actor });
      const ordinary = await cli(row, ['workflows', 'create', '--file', 'ordinary.json', '--skip-checks', '--json'], reader);
      const created = await cli(row, ['workflows', 'create', '--file', 'fixed.json', '--skip-checks', '--json']);
      const final = await fetch(root + workflows + '/' + fixed, { headers: { authorization: 'Bearer ' + reader } });
      const finalBody = await final.json();
      const ordinaryId = ordinary.exit === 0 ? JSON.parse(ordinary.stdout).id : null;
      const [reject, sibling, admin] = captured(row, start, 'POST', workflows, [201, 400, 403, 409, 500], 3);
      captured(row, start, 'GET', workflows + '/' + fixed, [200, 404], 2);
      captured(row, start, 'GET', workflows, [200]);
      observed.fixed = { chosen: fixed, readbackId: finalBody.id ?? null, status: final.status, slug: finalBody.slug };
      observed.refusal = { exit: rejected.exit, status: reject.status, code: JSON.parse(rejected.stdout).code,
        independentStatus: gone.status, matchingSlugs: catalog.items.length };
      observed.controls = { member: { exit: ordinary.exit, status: sibling.status, id: ordinaryId },
        admin: { exit: created.exit, status: admin.status } };
      if (ordinaryId) {
        const reopen = Date.now();
        observed.controls.member.slug = (await http(workflows + '/' + ordinaryId, 200, { key: actor })).slug;
        captured(row, reopen, 'GET', workflows + '/' + ordinaryId, [200]);
      }
      return () => {
        assert.equal(observed.refusal.status, 403);
        assert.equal(observed.refusal.code, 'forbidden');
        assert.notEqual(rejected.exit, 0);
        assert.equal(gone.status, 404);
        assert.equal(catalog.items.length, 0);
        assert.equal(ordinary.exit, 0);
        assert.equal(sibling.status, 201);
        assert.notEqual(ordinaryId, fixed);
        assert.equal(observed.controls.member.slug, 'qa27-ordinary-member-workflow');
        assert.equal(created.exit, 0);
        assert.equal(admin.status, 201);
        assert.equal(final.status, 200);
        assert.equal(finalBody.id, fixed);
        assert.equal(finalBody.slug, slug);
      };
    });

  await check('cli-resave-identical-workflow-definition-without-version-rotation',
    'apps/subkit/src/commands/workflows.ts:630-639 (released update help); apps/engine/src/api/operations/workflow-authoring.ts:208-223',
    'Reapplying the exact same definition retains its workflow ID and ordered history. Editing a transform creates exactly one new version on that same workflow.',
    async (row, observed) => {
      const original = fixture('qa27-resave-definition');
      writeFileSync('unchanged.json', JSON.stringify(original));
      writeFileSync('changed.json', JSON.stringify(fixture(original.slug, 'revised')));
      const created = await http(workflows, 201, { method: 'POST', body: original, key: actor });
      const path = workflows + '/' + created.id;
      const history = async () => (await http(path + '/history', 200)).items.map(({ id, version, checksum }) => ({
        id, version, checksum,
      }));
      const before = await history();
      assert.equal(before.length, 1);
      await delay(5);
      const start = Date.now();
      const command = ['workflows', 'update', created.id, '--skip-checks', '--json', '--file'];
      const same = await cli(row, [...command, 'unchanged.json']);
      const afterSame = await history();
      const changed = await cli(row, [...command, 'changed.json']);
      const afterChange = await history();
      const statuses = captured(row, start, 'PUT', path, [200, 400, 500], 2).map(item => item.status);
      captured(row, start, 'GET', path + '/history', [200], 2);
      Object.assign(observed, { before, afterSame, afterChange, statuses,
        ids: [same, changed].map(result => result.exit === 0 ? JSON.parse(result.stdout).id : null) });
      return () => {
        assert.deepEqual(statuses, [200, 200]);
        assert.deepEqual([same.exit, changed.exit], [0, 0]);
        assert.deepEqual(observed.ids, [created.id, created.id]);
        assert.deepEqual(afterSame, before);
        assert.equal(afterChange.length, 2);
        assert.deepEqual(afterChange.slice(1), before);
        assert.notEqual(afterChange[0].checksum, before[0].checksum);
        assert.equal(afterChange[0].version, before[0].version + 1);
      };
    });

  await check('cli-replace-file-at-inline-byte-cap-preserving-history',
    'apps/engine/src/api/operations/files.ts:265-304; packages/shared/src/files-constants.ts:1; apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md:61-76',
    'Replacing a file with exactly 5 MiB succeeds on its original ID. The current bytes match the replacement and the earlier version still returns the original bytes.',
    async (row, observed) => {
      const before = Buffer.from('Inbound stock statement before replacement\n');
      const replacement = Buffer.alloc(5 * 1024 * 1024, 0x31);
      writeFileSync('before.txt', before);
      writeFileSync('stock-replacement.bin', replacement);
      const uploaded = await cli(row, ['files', 'upload', 'before.txt', '--json']);
      assert.equal(uploaded.exit, 0);
      const { id } = JSON.parse(uploaded.stdout);
      const path = '/v1/files/' + id;
      const versions = async () => (await http(path + '/versions', 200)).items.map(({ version, current }) => ({
        version, current,
      }));
      async function read(route) {
        const response = await fetch(root + route, { signal: AbortSignal.timeout(20000), headers: {
          authorization: 'Bearer ' + reader,
        } });
        const bytes = Buffer.from(await response.arrayBuffer());
        return { status: response.status, sha256: sha(bytes), bytes: bytes.length };
      }
      const firstVersions = await versions();
      assert.deepEqual(firstVersions, [{ version: 1, current: true }]);
      await delay(5);
      const start = Date.now();
      const changed = await cli(row, ['files', 'replace', id, 'stock-replacement.bin', '--json']);
      const [replace] = captured(row, start, 'POST', path + '/replace', [200, 400, 413, 422, 500]);
      const after = await versions();
      const current = await read(path + '/content');
      const original = await read(path + '/versions/1/content');
      captured(row, start, 'GET', path + '/versions', [200]);
      captured(row, start, 'GET', path + '/content', [200]);
      captured(row, start, 'GET', path + '/versions/1/content', [200]);
      Object.assign(observed, { status: replace.status, id, firstVersions, after, current, original,
        cliId: changed.exit === 0 ? JSON.parse(changed.stdout).id : null });
      return () => {
        assert.equal(replace.status, 200);
        assert.equal(changed.exit, 0);
        assert.equal(observed.cliId, id);
        assert.deepEqual(after, [{ version: 2, current: true }, { version: 1, current: false }]);
        assert.deepEqual(current, { status: 200, sha256: sha(replacement), bytes: replacement.length });
        assert.deepEqual(original, { status: 200, sha256: sha(before), bytes: before.length });
      };
    });

  await check('cli-runtime-log-window-recovers-after-limit-overflow',
    'apps/engine/src/http/routes/diagnostics/logs.ts:31-64; apps/engine/src/http/openapi.ts:30-39',
    'Limit 2001 receives HTTP 400 bad_request and returns no log entries. Limit 2000 returns the controlled retained HTTP log entry, which an independent administrator can read back.',
    async (row, observed) => {
      const member = await http('/v1/identity/users', 201, { key: actor, method: 'POST', body: {
        email: 'log-observer@example.test', display_name: 'Synthetic log observer', role: 'admin', invite: {},
      } });
      await http('/v1/identity/invites/redeem', 200, { key: actor, method: 'POST', body: {
        token: member.invite.plaintext_token,
      } });
      const key = (await http('/v1/identity/api-keys', 201, { key: actor, method: 'POST', body: {
        owner_kind: 'user', owner_id: member.id, name: 'Synthetic log readback',
      } })).plaintext_key;
      const fixtureItem = await http(workflows, 201, { key: actor, method: 'POST', body: fixture('qa27-log-limit') });
      const marker = workflows + '/' + fixtureItem.id;
      const from = Date.now();
      await http(marker, 200);
      captured(row, from, 'GET', marker, [200]);
      const logRoute = '/v1/diagnostics/logs';
      const args = ['logs', '--module', 'http', '--action', 'request.completed', '--since', String(from), '--limit'];
      const query = limit => logRoute + '?' + new URLSearchParams({
        since: String(from), limit: String(limit), module: 'http', action: 'request.completed',
      });
      const start = Date.now();
      const refused = await cli(row, [...args, '2001']);
      const independentRefusal = await http(query(2001), 400, { key });
      const recovered = await cli(row, [...args, '2000']);
      const window = await http(query(2000), 200, { key });
      const statuses = captured(row, start, 'GET', logRoute, [200, 400, 500], 4).map(item => item.status);
      const entry = window.entries.find(item => item.fields?.path === marker);
      Object.assign(observed, { marker, statuses, reason: independentRefusal.code, receipt: entry ? {
        ts: entry.ts, level: entry.level, module: entry.module, action: entry.action, path: entry.fields.path,
      } : null });
      return () => {
        assert.deepEqual(statuses, [400, 400, 200, 200]);
        assert.equal(independentRefusal.code, 'bad_request');
        assert.notEqual(refused.exit, 0);
        assert.equal(refused.stdout, '');
        assert.equal(recovered.exit, 0);
        assert.ok(entry);
        assert.ok(recovered.stdout.includes(marker));
      };
    });
}
