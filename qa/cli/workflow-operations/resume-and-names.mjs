import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';

export async function runContinuity({ admin, base, calls, check, cli, digest, executionId,
  http, outbound, releaseHold, root, transform, until, workflow }) {
  await check('cli-reopen-observation-after-disconnected-workflow-follow',
    'Losing the original CLI stream cannot cancel the execution. A new tail process can read its terminal event.',
    async (row, observed) => {
      let live;
      const relay = createServer((incoming, downstream) => {
        const upstream = request(base + incoming.url, {
          method: incoming.method, headers: incoming.headers,
        }, response => {
          downstream.writeHead(response.statusCode, response.headers);
          if (incoming.url.endsWith('/stream')) {
            live = downstream;
            downstream.flushHeaders();
          }
          response.pipe(downstream);
        });
        upstream.on('error', () => downstream.destroy());
        downstream.on('close', () => upstream.destroy());
        incoming.pipe(upstream);
      });
      await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve));
      let original;
      try {
        const id = await workflow(row, 'dispatch-follow-reconnect', [
          transform('first', 'started'), outbound('wait-for-transport-drop', '/hold'),
          transform('finish', 'completed-once'),
        ]);
        const relayBase = 'http://127.0.0.1:' + relay.address().port;
        original = cli(row, ['workflows', 'run', id, '--follow'], admin, relayBase);
        await until(() => live && calls.some(call => call.path === '/hold'), Boolean);
        const active = (await http(row, root + '?limit=50')).items.find(item => item.workflow_id === id);
        observed.active = { id: active?.id, status: active?.status };
        assert.equal(active?.status, 'running');
        live.destroy();
        const interrupted = await original;
        observed.initialExit = interrupted.exit;
        observed.initialSawTerminal = interrupted.stdout.includes('execution.succeeded');
        releaseHold();
        const final = await until(() => http(row, root + '/' + active.id), run => run.status === 'succeeded');
        const tail = await cli(row, ['executions', 'tail', active.id]);
        observed.final = { id: final.id, status: final.status };
        observed.resumedExit = tail.exit;
        observed.tailEvents = tail.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line).type);
        observed.savedExecutions = (await http(row, root + '?limit=50')).items.filter(item => item.workflow_id === id).length;
        assert.notEqual(interrupted.exit, 0);
        assert.equal(observed.initialSawTerminal, false);
        assert.equal(tail.exit, 0);
        assert.equal(observed.tailEvents.filter(type => type === 'execution.succeeded').length, 1);
        assert.equal(observed.savedExecutions, 1);
      } finally {
        releaseHold();
        relay.closeAllConnections();
        relay.close();
        await original;
      }
    });

  await check('cli-download-uses-original-unicode-filename-by-default',
    'Default CLI download preserves the exact independent HTTP filename, including literal percent text and Unicode.',
    async (row, observed) => {
      const name = 'Übergabe 50%25_日本語.csv';
      const bytes = Buffer.from('position,menge\nÄ,50\n');
      mkdirSync('upload-source');
      writeFileSync('upload-source/' + name, bytes);
      const upload = await cli(row, ['files', 'upload', 'upload-source/' + name, '--json']);
      assert.equal(upload.exit, 0);
      const { id } = JSON.parse(upload.stdout);
      const route = '/v1/files/' + id;
      const metadata = await http(row, route);
      const response = await fetch(base + route + '/content', {
        headers: { authorization: 'Bearer ' + admin }, signal: AbortSignal.timeout(15000),
      });
      observed.http = { status: response.status, filename: metadata.filename,
        disposition: response.headers.get('content-disposition'),
        sha256: digest(Buffer.from(await response.arrayBuffer())) };
      const before = new Set(readdirSync('.'));
      const download = await cli(row, ['files', 'download', id]);
      observed.exit = download.exit;
      observed.added = readdirSync('.').filter(item => !before.has(item)).map(item =>
        ({ filename: item, sha256: digest(readFileSync(item)) }));
      assert.equal(observed.http.status, 200);
      assert.equal(observed.http.filename, name);
      assert.equal(observed.http.sha256, digest(bytes));
      assert.equal(observed.exit, 0);
      assert.deepEqual(observed.added, [{ filename: name, sha256: digest(bytes) }]);
    });

  await check('cli-deliver-two-distinct-named-documents-in-one-run',
    'The repeatable option keeps the purchase order and its matching receipt in distinct input slots for one saved workflow.',
    async (row, observed) => {
      const order = Buffer.from([0x00, 0x14, 0x49, 0x1a, 0xff]);
      const receipt = Buffer.from([0x09, 0x15, 0x4a, 0x1b, 0x00]);
      writeFileSync('order-document.bin', order);
      writeFileSync('receipt-document.bin', receipt);
      const inputSchema = { type: 'object', properties: { order: { type: 'object' }, receipt: { type: 'object' } },
        required: ['order', 'receipt'] };
      const id = await workflow(row, 'match-order-and-receipt', [
        outbound('deliver', '/paired-intake', 'POST', { multipart: [
          { name: 'order', file: '${input.order}' }, { name: 'receipt', file: '${input.receipt}' },
        ] }),
      ], inputSchema);
      const run = await cli(row, ['workflows', 'run', id, '--input-file', 'order=order-document.bin',
        '--input-file', 'receipt=receipt-document.bin']);
      observed.exit = run.exit;
      observed.expected = { order: digest(order), receipt: digest(receipt) };
      observed.receiver = calls.filter(call => call.path === '/paired-intake');
      const history = (await http(row, root + '?limit=100')).items.filter(item => item.workflow_id === id);
      observed.saved = history.map(item => ({ id: item.id, status: item.status }));
      if (run.exit !== 0) {
        observed.failure = run.stderr.trim();
        const reverse = await cli(row, ['workflows', 'run', id, '--input-file', 'receipt=receipt-document.bin',
          '--input-file', 'order=order-document.bin']);
        observed.reverse = { exit: reverse.exit, error: reverse.stderr.trim() };
        observed.beforeHttpControl = (await http(row, root + '?limit=100')).items.filter(item => item.workflow_id === id).length;
        const upload = async name => {
          const result = await cli(row, ['files', 'upload', name, '--json']);
          assert.equal(result.exit, 0);
          return { $file: JSON.parse(result.stdout).id };
        };
        const control = await http(row, root, 200, { source: 'saved', workflow_id: id,
          input: { order: await upload('order-document.bin'), receipt: await upload('receipt-document.bin') } });
        const readback = await http(row, root + '/' + control.execution_id);
        observed.httpControl = { status: readback.status, receiver: calls.filter(call => call.path === '/paired-intake') };
        assert.equal(control.status, 'succeeded');
        assert.deepEqual(observed.httpControl.receiver, [{ path: '/paired-intake', parts: observed.expected }]);
      }
      assert.equal(run.exit, 0, 'A repeatable CLI input rejected a valid two-document run');
      const detail = await http(row, root + '/' + executionId(run));
      observed.distinct = detail.input?.order?.$file !== detail.input?.receipt?.$file;
      assert.equal(detail.status, 'succeeded');
      assert.ok(observed.distinct);
      assert.deepEqual(observed.saved, [{ id: detail.id, status: 'succeeded' }]);
      assert.deepEqual(observed.receiver, [{ path: '/paired-intake', parts: observed.expected }]);
    });
}
