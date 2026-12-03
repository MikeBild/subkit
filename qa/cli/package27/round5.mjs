import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const files = '/v1/files';
const digest = value => createHash('sha256').update(value).digest('hex');

export async function runRound({ actor, reader, page, root, http, cli, check, captured }) {
  await page.goto('about:blank');
  await delay(50);
  const upload = (filename, content) => http(files + '/inline', 201, {
    method: 'POST', key: actor, body: { filename, content_type: 'text/plain',
      content_base64: Buffer.from(content).toString('base64') },
  });

  await check('cli-file-inventory-recovers-at-maximum-page-size',
    'apps/engine/src/api/files-schemas.ts:197-225; apps/engine/src/api/operations/files.ts:65-85; apps/engine/src/http/openapi.ts:30-39',
    'Limit 101 returns HTTP 400 bad_request without a page. Limit 100 returns exactly 100 stored IDs and its continuation returns the one remaining file.',
    async (row, observed) => {
      const inventory = [];
      const fixture = index => upload('qa27-inventory-' + index + '.txt', 'Inventory boundary row ' + index);
      inventory.push(await fixture(0));
      await delay(20);
      inventory.push(await fixture(1));
      await delay(20);
      for (let offset = 2; offset < 101; offset += 8) {
        inventory.push(...await Promise.all(Array.from({ length: Math.min(8, 101 - offset) },
          (_, index) => fixture(offset + index))));
      }
      const ids = inventory.map(item => item.id).sort();
      assert.equal(new Set(ids).size, 101);
      const args = ['files', 'list', '--json', '--limit'];
      const start = Date.now();
      const exceeded = await cli(row, [...args, '101']);
      const accepted = await cli(row, [...args, '100']);
      const first = accepted.stdout ? JSON.parse(accepted.stdout) : {};
      const remaining = first.next_cursor ? await cli(row, [...args, '100', '--cursor', first.next_cursor]) : null;
      const second = remaining?.stdout ? JSON.parse(remaining.stdout) : {};
      const oracle = await http(files + '?limit=100', 200);
      const oracleEnd = oracle.next_cursor ? await http(files + '?' + new URLSearchParams({
        limit: '100', cursor: oracle.next_cursor,
      }), 200) : null;
      observed.statuses = captured(row, start, 'GET', files, [200, 400, 500],
        3 + Number(Boolean(remaining)) + Number(Boolean(oracleEnd))).map(event => event.status);
      const error = exceeded.stdout ? JSON.parse(exceeded.stdout) : {};
      const idList = data => data.items?.map(item => item.id) ?? [];
      observed.limit = { rejectedExit: exceeded.exit, reason: error.code ?? null,
        rejectedRows: idList(error), firstRows: idList(first), secondRows: idList(second), cursor: first.next_cursor };
      observed.http = { total: oracle.total, firstRows: idList(oracle), secondRows: idList(oracleEnd ?? {}) };
      return () => {
        assert.deepEqual(observed.statuses, [400, 200, 200, 200, 200]);
        assert.notEqual(exceeded.exit, 0);
        assert.equal(error.code, 'bad_request');
        assert.deepEqual(observed.limit.rejectedRows, []);
        assert.equal(accepted.exit, 0);
        assert.equal(remaining?.exit, 0);
        assert.equal(observed.http.total, 101);
        assert.equal(observed.limit.firstRows.length, 100);
        assert.equal(observed.limit.secondRows.length, 1);
        assert.deepEqual(observed.limit.firstRows, observed.http.firstRows);
        assert.deepEqual(observed.limit.secondRows, observed.http.secondRows);
        assert.deepEqual([...observed.limit.firstRows, ...observed.limit.secondRows].sort(), ids);
      };
    });

  await check('cli-protect-file-bytes-from-workflow-only-credentials',
    'apps/engine/src/http/routes/files.ts:131-140,333-345; apps/engine/src/http/middleware/require-permission.ts:19-35',
    'A working workflow-read-only credential receives HTTP 403 forbidden for file content with no bytes disclosed. A file-read credential and the independent reader obtain the exact synthetic bytes.',
    async (row, observed) => {
      const bytes = 'Private synthetic inventory receipt Zürich 東京\n';
      const stored = await upload('scope-receipt.txt', bytes);
      const person = await http('/v1/identity/users', 201, { method: 'POST', key: actor, body: {
        email: 'download-scope@example.test', display_name: 'Synthetic file scope account', role: 'member', invite: {},
      } });
      await http('/v1/identity/invites/redeem', 200, { method: 'POST', key: actor, body: {
        token: person.invite.plaintext_token,
      } });
      const issue = async (name, scopes) => (await http('/v1/identity/api-keys', 201, {
        method: 'POST', key: actor, body: { name, scopes, owner_kind: 'user', owner_id: person.id },
      })).plaintext_key;
      const workflowOnly = await issue('Synthetic workflow reader', ['workflow:read']);
      const fileOnly = await issue('Synthetic file reader', ['file:read']);
      const readWorkflow = await http('/v1/workflows?limit=1', 200, { key: workflowOnly });
      assert.ok(Array.isArray(readWorkflow.items));
      const route = files + '/' + stored.id + '/content';
      const get = key => fetch(root + route, { signal: AbortSignal.timeout(12000),
        headers: { authorization: 'Bearer ' + key } });
      const start = Date.now();
      const denied = await cli(row, ['files', 'download', stored.id, '--output', '-'], workflowOnly);
      const denial = await get(workflowOnly);
      const denialBody = await denial.text();
      const allowed = await cli(row, ['files', 'download', stored.id, '--output', '-'], fileOnly);
      const independent = await get(reader);
      const content = await independent.text();
      observed.statuses = captured(row, start, 'GET', route, [200, 400, 403, 404, 500], 4).map(event => event.status);
      observed.denial = { status: denial.status, code: denial.status === 403 ? JSON.parse(denialBody).code : null,
        cliExit: denied.exit, cliBytes: Buffer.byteLength(denied.stdout), leaked: denialBody.includes(bytes) };
      observed.allowed = { cliExit: allowed.exit, sha256: digest(allowed.stdout),
        httpStatus: independent.status, httpSha256: digest(content) };
      return () => {
        assert.deepEqual(observed.statuses, [403, 403, 200, 200]);
        assert.equal(observed.denial.code, 'forbidden');
        assert.equal(observed.denial.leaked, false);
        assert.notEqual(denied.exit, 0);
        assert.equal(observed.denial.cliBytes, 0);
        assert.equal(allowed.exit, 0);
        assert.equal(digest(allowed.stdout), digest(bytes));
        assert.equal(independent.status, 200);
        assert.equal(digest(content), digest(bytes));
      };
    });
}
